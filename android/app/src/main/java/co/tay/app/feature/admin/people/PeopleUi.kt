package co.tay.app.feature.admin.people

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.domain.model.DesignationStatus
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.SystemRole
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

// Small building blocks shared by the people screens.

/**
 * Standard loading / error / content frame for a screen whose data is fetched once and then refreshed (pull to refresh).
 * [content] receives the data and must be scrollable (a LazyColumn / LazyVerticalGrid).
 */
@Composable
fun <T> LoadableBox(state: Loadable<T>, onRetry: () -> Unit, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) {
    when (state) {
        Loadable.Loading -> SkeletonList(modifier = modifier)
        is Loadable.Failed -> Box(modifier.fillMaxSize().verticalScroll(rememberScrollState())) { ErrorState(state.error, onRetry = onRetry) }
        is Loadable.Content -> PullRefreshBox(state.refreshing, onRetry, modifier) { content(state.data) }
    }
}

fun SystemRole.tone(): Tone = when (this) {
    SystemRole.Admin -> Tone.Brand
    SystemRole.Manager -> Tone.Info
    else -> Tone.Neutral
}

fun DirectoryEntry.pickerOption() = Option(id, name, hint = email.takeIf { it.isNotBlank() })

/** Vertical/elbow connector lines for one row of an indented tree. The parent Row must use `IntrinsicSize.Min` height. */
@Composable
fun TreeGuides(depth: Int, continues: List<Boolean>, isLast: Boolean, modifier: Modifier = Modifier) {
    if (depth <= 0) return
    val color = TayTheme.colors.borderStrong
    Row(modifier.fillMaxHeight()) {
        for (level in 1..depth) {
            val elbow = level == depth
            val goesOn = continues.getOrElse(level) { false }
            Box(
                Modifier.width(16.dp).fillMaxHeight().drawBehind {
                    val x = 8.dp.toPx()
                    val stroke = 1.dp.toPx()
                    if (elbow) {
                        drawLine(color, Offset(x, 0f), Offset(x, if (isLast) size.height / 2 else size.height), stroke)
                        drawLine(color, Offset(x, size.height / 2), Offset(size.width, size.height / 2), stroke)
                    } else if (goesOn) {
                        drawLine(color, Offset(x, 0f), Offset(x, size.height), stroke)
                    }
                },
            )
        }
    }
}

/**
 * Post (designation) picker: a field that opens a searchable bottom sheet showing the hierarchy as an indented tree
 * (web `DesignationPicker`). [value] is the post id or "" for none; [noneLabel] adds a "no post" choice.
 */
@Composable
fun DesignationPickerField(
    posts: List<Designation>,
    value: String,
    onChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    noneLabel: String? = null,
    hint: String? = null,
    error: String? = null,
    required: Boolean = false,
) {
    var open by remember { mutableStateOf(false) }
    val c = TayTheme.colors
    val selected = posts.firstOrNull { it.id == value }
    val text = selected?.name ?: noneLabel ?: tr("Select a post")
    FieldFrame(label, modifier, required, hint, error) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .semantics { role = Role.DropdownList }
                .clickable { open = true }
                .border(BorderStroke(1.dp, if (error != null) c.danger else c.border), AppShapes.control)
                .padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = if (selected == null) c.subtle else c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Icon(Lucide.ChevronDown, null, Modifier.size(18.dp), tint = c.subtle)
        }
    }
    if (open) DesignationSheet(label, posts, value, noneLabel, onDismiss = { open = false }, onPick = { onChange(it); open = false })
}

@Composable
private fun DesignationSheet(title: String, posts: List<Designation>, value: String, noneLabel: String?, onDismiss: () -> Unit, onPick: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    val c = TayTheme.colors
    val tree = remember(posts) { HierarchyTree.rows(posts) }
    val search = query.trim().lowercase()
    val matches = if (search.isEmpty()) tree else tree.filter { p -> p.name.lowercase().contains(search) || p.path.any { it.lowercase().contains(search) } }
    TayBottomSheet(onDismiss = onDismiss, title = title) {
        if (posts.size > 6) SearchField(query, { query = it }, Modifier.padding(horizontal = 16.dp, vertical = 4.dp), placeholder = tr("Search posts"))
        LazyColumn(Modifier.weight(1f, fill = false).imePadding()) {
            if (noneLabel != null && search.isEmpty()) {
                item(key = "__none__") { PostChoiceRow(noneLabel, null, value.isEmpty(), 0, emptyList(), true, false) { onPick("") } }
            }
            items(matches, key = { it.id }) { p ->
                PostChoiceRow(
                    p.name, if (search.isNotEmpty() && p.path.isNotEmpty()) HierarchyTree.pathLabel(p.path) else null, p.id == value,
                    if (search.isEmpty()) p.depth.coerceAtMost(8) else 0, p.continues, p.isLast, p.post.status == DesignationStatus.PendingReview,
                ) { onPick(p.id) }
            }
            if (matches.isEmpty()) item { Text(tr("No posts match"), Modifier.padding(16.dp), color = c.subtle, style = MaterialTheme.typography.bodyMedium) }
        }
    }
}

@Composable
private fun PostChoiceRow(name: String, sub: String?, selected: Boolean, depth: Int, continues: List<Boolean>, isLast: Boolean, pending: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().height(IntrinsicSize.Min).heightIn(min = 52.dp)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .semantics { this.selected = selected }
            .padding(start = 16.dp, end = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TreeGuides(depth, continues, isLast)
        RadioButton(selected, null, colors = RadioButtonDefaults.colors(selectedColor = c.brand))
        Column(Modifier.weight(1f).padding(start = 8.dp, top = 6.dp, bottom = 6.dp)) {
            Text(name, style = MaterialTheme.typography.bodyMedium, color = c.fg)
            sub?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
        }
        if (pending) TayBadge(tr("Pending"), tone = Tone.Warning)
    }
}
