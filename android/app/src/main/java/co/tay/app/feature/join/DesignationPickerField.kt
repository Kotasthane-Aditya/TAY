package co.tay.app.feature.join

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.data.remote.dto.JoinDesignation
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

/** An extra choice shown after the posts (e.g. "My post isn't listed"). Selecting it reports [id]. */
data class ExtraPostOption(val id: String, val label: String, val description: String? = null, val icon: ImageVector? = null)

/**
 * Searchable single-select post picker (web `DesignationPicker`). Shows the hierarchy indented by depth; while searching it
 * lists matches with their reporting path. [noneLabel] adds a "none" row that selects null.
 */
@Composable
fun DesignationPickerField(
    posts: List<JoinDesignation>,
    value: String?,
    onChange: (String?) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    placeholder: String = tr("Select…"),
    required: Boolean = false,
    hint: String? = null,
    error: String? = null,
    noneLabel: String? = null,
    extraOption: ExtraPostOption? = null,
    enabled: Boolean = true,
) {
    val c = TayTheme.colors
    var open by rememberSaveable { mutableStateOf(false) }
    val tree = remember(posts) { DesignationTree.flatten(posts) }
    val selected = tree.firstOrNull { it.post.id == value }
    val summary = when {
        selected != null -> selected.post.name
        extraOption != null && value == extraOption.id -> extraOption.label
        else -> null
    }
    val sub = selected?.path?.takeIf { it.isNotEmpty() }?.let { DesignationTree.pathLabel(it) }
    FieldFrame(label, modifier, required, hint, error) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .semantics { role = Role.DropdownList }
                .clickable(enabled = enabled) { open = true }
                .border(androidx.compose.foundation.BorderStroke(1.dp, if (error != null) c.danger else c.border), AppShapes.control)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f)) {
                Text(summary ?: placeholder, style = MaterialTheme.typography.bodyMedium, color = if (summary == null) c.subtle else c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                sub?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
            Icon(Lucide.ChevronDown, null, Modifier.size(18.dp), tint = c.subtle)
        }
    }
    if (open) PickerSheet(label, tree, value, noneLabel, extraOption, onDismiss = { open = false }) { onChange(it); open = false }
}

@Composable
private fun PickerSheet(title: String, tree: List<FlatPost>, value: String?, noneLabel: String?, extra: ExtraPostOption?, onDismiss: () -> Unit, onPick: (String?) -> Unit) {
    val c = TayTheme.colors
    var query by rememberSaveable { mutableStateOf("") }
    val searching = query.isNotBlank()
    val shown = remember(tree, query) { DesignationTree.search(tree, query) }
    TayBottomSheet(onDismiss = onDismiss, title = title) {
        if (tree.size > 6) SearchField(query, { query = it }, Modifier.padding(horizontal = 16.dp, vertical = 4.dp), placeholder = tr("Search posts"))
        LazyColumn(Modifier.weight(1f, fill = false).imePadding()) {
            if (noneLabel != null && !searching) {
                item("none") { PostRow(noneLabel, null, 0, null, selected = value == null, onClick = { onPick(null) }) }
            }
            items(shown, key = { it.post.id }) { p ->
                PostRow(p.post.name, if (searching) p.path.takeIf { it.isNotEmpty() }?.let(DesignationTree::pathLabel) else null, if (searching) 0 else p.depth, null, selected = p.post.id == value, onClick = { onPick(p.post.id) })
            }
            if (extra != null) item("extra") { PostRow(extra.label, extra.description, 0, extra.icon, selected = value == extra.id, onClick = { onPick(extra.id) }) }
            if (shown.isEmpty() && extra == null) item("empty") { Text(tr("No matching posts"), Modifier.padding(16.dp), color = c.subtle, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

@Composable
private fun PostRow(label: String, sub: String?, depth: Int, icon: ImageVector?, selected: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp)
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(start = 16.dp + (depth * 20).dp, end = 16.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (depth > 0) Text("└", color = c.borderStrong, style = MaterialTheme.typography.bodyMedium)
        if (icon != null) Icon(icon, null, Modifier.size(18.dp), tint = c.brandStrong)
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, color = c.fg)
            sub?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
        }
        if (selected) Icon(Lucide.Check, tr("Selected"), Modifier.size(18.dp), tint = c.brand)
    }
}
