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

@Composable
fun CategoriesScreen(vm: CategoriesViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    CategoriesContent(state, vm)
}

@Composable
fun CategoriesContent(state: CategoriesUiState, vm: CategoriesViewModel) {
    val c = TayTheme.colors
    ScreenScaffold(
        title = "Categories & numbering",
        floatingActionButton = {
            if (state.categories != null) ExtendedFloatingActionButton(
                onClick = { vm.openNew() }, containerColor = c.brand, contentColor = c.brandFg, icon = { Icon(Lucide.Plus, null) }, text = { Text("New category") },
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
                                    "Every task in a category is numbered automatically using its prefix, e.g. HR-0001, HR-0002. People with the “Assign tasks” permission can type a manual number instead on the Assign tasks screen (manual override). Numbers are never reused.",
                                    style = MaterialTheme.typography.bodySmall, color = c.muted,
                                )
                            }
                        }
                    }
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        ChoiceChips(
                            options = CategoryRules.TYPES.map { Option(it, "${it.plural} (${state.counts[it] ?: 0})") },
                            selected = setOf(state.tab), onToggle = vm::selectTab,
                        )
                    }
                    if (state.visible.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                        TayCard {
                            EmptyState(
                                "No ${state.tab.plural.lowercase()} yet",
                                action = { TayButton("New category", { vm.openNew() }, leadingIcon = Lucide.Plus) },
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
            title = if (conflict) "Can't delete ${d.category.name}" else "Delete ${d.category.name}?",
            message = d.conflict ?: "Categories that already have tasks cannot be deleted — deactivate them instead.",
            confirmLabel = if (conflict) "Deactivate instead" else "Delete",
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
                androidx.compose.foundation.layout.Box(Modifier.size(12.dp).clip(CircleShape).background(parseHexColor(cat.color)).semantics { contentDescription = "Colour ${cat.color}" })
                Text(cat.name, Modifier.weight(1f), style = MaterialTheme.typography.titleSmall, color = if (cat.active) c.fg else c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Switch(
                    cat.active, { vm.setActive(cat, it) }, enabled = !toggling,
                    modifier = Modifier.semantics { contentDescription = "${if (cat.active) "Deactivate" else "Activate"} ${cat.name}" },
                    colors = SwitchDefaults.colors(checkedTrackColor = c.brand, checkedThumbColor = c.brandFg, uncheckedTrackColor = c.surface3, uncheckedThumbColor = c.surface, uncheckedBorderColor = c.borderStrong),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Column {
                    Text("Prefix", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(cat.prefix, style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.muted)
                }
                Column {
                    Text("Next number", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(CategoryRules.fmtNumber(cat.prefix, cat.nextSequence), style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.fg)
                }
                Column {
                    Text("Status", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    Text(if (cat.active) "Active" else "Inactive", style = MaterialTheme.typography.bodyMedium, color = if (cat.active) c.success else c.muted)
                }
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TayButton("Edit", { vm.openEdit(cat) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Pencil)
                TayButton("Delete", { vm.askDelete(cat) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Trash2)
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
        title = if (e.isNew) "New category" else "Edit ${existing?.name.orEmpty()}", onDismiss = vm::closeEditor,
        confirmLabel = if (e.isNew) "Create category" else "Save changes", onConfirm = vm::save, loading = e.saving, modifier = Modifier.padding(16.dp),
    ) {
        TayTextField(f.name, vm::onName, label = "Name", required = true, placeholder = "e.g. Human Resources", error = e.errors["name"], maxLength = 100)
        FieldFrame("Type") {
            ChoiceChips(options = CategoryRules.TYPES.map { Option(it, it.label) }, selected = setOf(f.type), onToggle = vm::onType)
        }
        TayTextField(
            f.prefix, vm::onPrefix, label = "Prefix", required = true, error = e.errors["prefix"], hint = "2–5 letters. Suggested from the name.",
            keyboardType = KeyboardType.Ascii, maxLength = 5,
        )
        FieldFrame("Next task number") {
            Text(
                CategoryRules.preview(f, existing), Modifier.fillMaxWidth().clip(co.tay.app.core.designsystem.AppShapes.control).background(c.surface2).padding(horizontal = 12.dp, vertical = 12.dp),
                style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.fg,
            )
        }
        ColorPickerField(f.color, vm::onColor, CategoryRules.SWATCHES, error = e.errors["color"])
        if (!e.isNew) {
            TayTextField(
                f.reset, vm::onReset, label = "Reset numbering to (optional)", placeholder = (existing?.nextSequence ?: 1).toString(),
                keyboardType = KeyboardType.Number, error = e.errors["nextSequence"], hint = "The next task created in this category will use this number.",
            )
            if (f.reset.isNotBlank()) {
                val lower = CategoryRules.resetsLower(existing, f.reset)
                InfoBanner(
                    if (lower) "This is lower than the current sequence (${existing?.nextSequence}). New tasks may clash with existing numbers and fail to save."
                    else "Changing the sequence affects every new task in this category. Existing task numbers are not changed.",
                    tone = if (lower) Tone.Danger else Tone.Warning, icon = Lucide.TriangleAlert,
                )
            }
        } else {
            Text("Numbering starts at ${CategoryRules.fmtNumber(f.prefix, 1)}.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}
