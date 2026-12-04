package co.tay.app.feature.admin.org

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import com.composables.icons.lucide.Hash
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import co.tay.app.core.i18n.tr

@Composable
fun CategoriesScreen(vm: CategoriesViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    CategoriesContent(state, vm)
}

@Composable
fun CategoriesContent(state: CategoriesUiState, vm: CategoriesViewModel) {
    val c = TayTheme.colors
    ScreenScaffold(
        title = tr("Categories & numbering"),
        floatingActionButton = {
            if (state.categories != null) ExtendedFloatingActionButton(
                onClick = { vm.openNew() }, containerColor = c.brand, contentColor = c.brandFg, icon = { Icon(Lucide.Plus, null) }, text = { Text(tr("New category")) },
            )
        },
    ) { padding ->
        ContentWidth(Modifier.padding(padding)) {
            co.tay.app.feature.admin.people.LoadableBox(state.load, vm::refresh) { _ ->
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 320.dp),
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 4.dp, bottom = 96.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        TayCard {
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Icon(Lucide.Hash, null, Modifier.size(18.dp), tint = c.brand)
                                Text(
                                    tr("Every task in a category is numbered automatically using its prefix, e.g. HR-0001, HR-0002. People with the “Assign tasks” permission can type a manual number instead on the Assign tasks screen (manual override). Numbers are never reused."),
                                    style = MaterialTheme.typography.bodySmall, color = c.muted,
                                )
                            }
                        }
                    }
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        ChoiceChips(
                            options = CategoryRules.TYPES.map { Option(it, tr("{name} ({count})", "name" to it.plural, "count" to (state.counts[it] ?: 0))) },
                            selected = setOf(state.tab), onToggle = vm::selectTab,
                        )
                    }
                    if (state.visible.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                        TayCard {
                            EmptyState(
                                when (state.tab) { CategoryType.Department -> tr("No departments yet"); CategoryType.Project -> tr("No projects yet"); CategoryType.Client -> tr("No clients yet") },
                                action = { TayButton(tr("New category"), { vm.openNew() }, leadingIcon = Lucide.Plus) },
                            )
                        }
                    }
                    items(state.visible, key = { it.id }) { cat -> CategoryCard(cat, toggling = state.togglingId == cat.id, vm = vm) }
                }
            }
        }
    }
    state.editor?.let { CategoryDialog(it, vm) }
    state.deleting?.let { d ->
        val conflict = d.conflict != null
        ConfirmDialog(
            title = if (conflict) tr("Can't delete {name}", "name" to d.category.name) else tr("Delete {name}?", "name" to d.category.name),
            message = d.conflict ?: tr("Categories that already have tasks cannot be deleted — deactivate them instead."),
            confirmLabel = if (conflict) tr("Deactivate instead") else tr("Delete"),
            onConfirm = vm::confirmDelete, onDismiss = vm::cancelDelete, destructive = !conflict, loading = d.busy,
        )
    }
}

@Composable
private fun CategoryCard(cat: Category, toggling: Boolean, vm: CategoriesViewModel) {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                androidx.compose.foundation.layout.Box(Modifier.size(12.dp).clip(CircleShape).background(parseHexColor(cat.color)).semantics { contentDescription = tr("Colour {color}", "color" to cat.color) })
                Text(cat.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = if (cat.active) c.fg else c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Switch(
                    cat.active, { vm.setActive(cat, it) }, enabled = !toggling,
                    modifier = Modifier.semantics { contentDescription = if (cat.active) tr("Deactivate {name}", "name" to cat.name) else tr("Activate {name}", "name" to cat.name) },
                    colors = SwitchDefaults.colors(checkedTrackColor = c.brand, checkedThumbColor = c.brandFg, uncheckedTrackColor = c.surface3, uncheckedThumbColor = c.surface, uncheckedBorderColor = c.borderStrong),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Column {
                    Text(tr("Prefix"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(cat.prefix, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.muted)
                }
                Column {
                    Text(tr("Next number"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(CategoryRules.fmtNumber(cat.prefix, cat.nextSequence), style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.fg)
                }
                Column {
                    Text(tr("Status"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(if (cat.active) tr("Active") else tr("Inactive"), style = MaterialTheme.typography.bodyMedium, color = if (cat.active) c.success else c.muted)
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TayButton(tr("Edit"), { vm.openEdit(cat) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Pencil)
                TayButton(tr("Delete"), { vm.askDelete(cat) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Trash2)
            }
        }
    }
}

@Composable
private fun CategoryDialog(e: CategoryEditor, vm: CategoriesViewModel) {
    val c = TayTheme.colors
    val f = e.form
    val existing = e.target
    TayDialog(
        title = if (e.isNew) tr("New category") else tr("Edit {orEmpty}", "orEmpty" to existing?.name.orEmpty()), onDismiss = vm::closeEditor,
        confirmLabel = if (e.isNew) tr("Create category") else tr("Save changes"), onConfirm = vm::save, loading = e.saving, modifier = Modifier.padding(16.dp),
    ) {
        TayTextField(f.name, vm::onName, label = tr("Name"), required = true, placeholder = tr("e.g. Human Resources"), error = e.errors["name"], maxLength = 100)
        FieldFrame(tr("Type")) {
            ChoiceChips(options = CategoryRules.TYPES.map { Option(it, it.label) }, selected = setOf(f.type), onToggle = vm::onType)
        }
        TayTextField(
            f.prefix, vm::onPrefix, label = tr("Prefix"), required = true, error = e.errors["prefix"], hint = tr("2–5 letters. Suggested from the name."),
            keyboardType = KeyboardType.Ascii, maxLength = 5,
        )
        FieldFrame(tr("Next task number")) {
            Text(
                CategoryRules.preview(f, existing), Modifier.fillMaxWidth().clip(co.tay.app.core.designsystem.AppShapes.control).background(c.surface2).padding(horizontal = 12.dp, vertical = 12.dp),
                style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.fg,
            )
        }
        ColorPickerField(f.color, vm::onColor, CategoryRules.SWATCHES, error = e.errors["color"])
        if (!e.isNew) {
            TayTextField(
                f.reset, vm::onReset, label = tr("Reset numbering to (optional)"), placeholder = (existing?.nextSequence ?: 1).toString(),
                keyboardType = KeyboardType.Number, error = e.errors["nextSequence"], hint = tr("The next task created in this category will use this number."),
            )
            if (f.reset.isNotBlank()) {
                val lower = CategoryRules.resetsLower(existing, f.reset)
                InfoBanner(
                    if (lower) tr("This is lower than the current sequence ({nextSequence}). New tasks may clash with existing numbers and fail to save.", "nextSequence" to existing?.nextSequence)
                    else tr("Changing the sequence affects every new task in this category. Existing task numbers are not changed."),
                    tone = if (lower) Tone.Danger else Tone.Warning, icon = Lucide.TriangleAlert,
                )
            }
        } else {
            Text(tr("Numbering starts at {number}.", "number" to CategoryRules.fmtNumber(f.prefix, 1)), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}
