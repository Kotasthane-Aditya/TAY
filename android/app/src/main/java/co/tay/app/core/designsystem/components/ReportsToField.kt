package co.tay.app.core.designsystem.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.i18n.tr
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DirectoryEntry
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.X

fun buildReportRoleSuggestions(
    meId: String?,
    designations: List<Designation>,
    people: List<DirectoryEntry>,
): List<String> {
    val seen = HashSet<String>()
    val occupiedPosts = HashSet<String>()
    val out = mutableListOf<String>()
    fun add(raw: String?) {
        val s = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return
        if (seen.add(s.lowercase())) out += s
    }
    people.filter { it.id != meId }.forEach { p ->
        val post = p.jobRole?.trim()?.takeIf { it.isNotEmpty() }
            ?: p.designationName?.trim()?.takeIf { it.isNotEmpty() }
        val name = p.name.trim()
        val phone = p.phone?.trim()?.takeIf { it.isNotEmpty() }
        if (post != null) occupiedPosts += post.lowercase()
        val head = if (post != null && name.isNotEmpty()) "$post — $name" else name.ifEmpty { post.orEmpty() }
        val value = listOfNotNull(head.takeIf { it.isNotEmpty() }, phone).joinToString(" · ")
        add(value)
    }
    designations.forEach { d ->
        val name = d.name.trim()
        if (name.isNotEmpty() && name.lowercase() !in occupiedPosts) add(name)
    }
    return out
}

private fun parseReportsList(raw: String): List<String> {
    val seen = HashSet<String>()
    val out = mutableListOf<String>()
    raw.split(',').forEach { part ->
        val s = part.trim()
        if (s.isNotEmpty() && seen.add(s.lowercase())) out += s
    }
    return out
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReportsToField(
    value: String,
    onValueChange: (String) -> Unit,
    suggestions: List<String>,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    placeholder: String? = null,
    maxLength: Int = 500,
) {
    val c = TayTheme.colors
    var expanded by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    val selected = remember(value) { parseReportsList(value) }
    val selectedKeys = remember(selected) { selected.map { it.lowercase() }.toSet() }
    val q = query.trim().lowercase()
    val matches = remember(q, suggestions) {
        if (q.isEmpty()) suggestions else suggestions.filter { it.lowercase().contains(q) }
    }

    fun commit(next: List<String>) {
        val joined = next.joinToString(", ")
        onValueChange(if (joined.length > maxLength) joined.take(maxLength) else joined)
    }

    fun toggleItem(item: String) {
        val k = item.trim().lowercase()
        if (k.isEmpty()) return
        if (k in selectedKeys) commit(selected.filterNot { it.lowercase() == k })
        else commit(selected + item.trim())
    }

    fun addCustom() {
        val s = query.trim()
        if (s.isEmpty()) return
        if (s.lowercase() !in selectedKeys) commit(selected + s)
        query = ""
    }

    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Box(Modifier.fillMaxWidth()) {
            TayTextField(
                value = query,
                onValueChange = { query = it },
                label = label,
                required = required && selected.isEmpty(),
                placeholder = placeholder,
                maxLength = 160,
                trailing = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (query.isNotBlank()) {
                            IconButton(onClick = { addCustom() }) {
                                Icon(Lucide.Plus, tr("Add"), Modifier.size(18.dp), tint = c.brandStrong)
                            }
                        }
                        IconButton(onClick = { expanded = !expanded }) {
                            Icon(Lucide.ChevronDown, tr("Existing roles"), Modifier.size(18.dp), tint = c.muted)
                        }
                    }
                },
            )
            DropdownMenu(
                expanded = expanded,
                onDismissRequest = { expanded = false },
                shape = RoundedCornerShape(14.dp),
                containerColor = c.surface,
                tonalElevation = 0.dp,
                shadowElevation = 8.dp,
                border = BorderStroke(1.dp, c.border),
            ) {
                if (matches.isNotEmpty()) {
                    Text(
                        tr("Existing roles & people").uppercase(),
                        Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp),
                        style = MaterialTheme.typography.labelSmall,
                        color = c.subtle,
                    )
                }
                matches.forEach { option ->
                    val active = option.lowercase() in selectedKeys
                    val sepIdx = option.indexOf(" — ")
                    val titleText: String
                    val subtitleText: String?
                    if (sepIdx != -1) {
                        val rolePart = option.substring(0, sepIdx).trim()
                        val restParts = option.substring(sepIdx + 3).split(" · ").map { it.trim() }.filter { it.isNotEmpty() }
                        titleText = restParts.firstOrNull() ?: option
                        val phonePart = restParts.drop(1).joinToString(" · ")
                        subtitleText = listOf(rolePart, phonePart).filter { it.isNotEmpty() }.joinToString(" · ").ifEmpty { null }
                    } else {
                        val parts = option.split(" · ").map { it.trim() }.filter { it.isNotEmpty() }
                        titleText = parts.firstOrNull() ?: option
                        subtitleText = parts.drop(1).joinToString(" · ").ifEmpty { null }
                    }
                    DropdownMenuItem(
                        text = {
                            Column {
                                Text(titleText, style = MaterialTheme.typography.bodyMedium, color = if (active) c.brandStrong else c.fg)
                                subtitleText?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.muted) }
                            }
                        },
                        trailingIcon = { if (active) Icon(Lucide.Check, null, Modifier.size(16.dp), tint = c.brandStrong) },
                        onClick = { toggleItem(option) },
                        modifier = Modifier.widthIn(min = 240.dp),
                    )
                }
                if (q.isNotEmpty() && matches.none { it.lowercase() == q }) {
                    DropdownMenuItem(
                        text = { Text(tr("Add “{value}”", "value" to query.trim()), style = MaterialTheme.typography.bodyMedium, color = c.brandStrong) },
                        onClick = { addCustom(); expanded = false },
                        modifier = Modifier.widthIn(min = 220.dp),
                    )
                } else if (matches.isEmpty()) {
                    DropdownMenuItem(
                        text = { Text(tr("Type a role or name and tap +"), style = MaterialTheme.typography.bodySmall, color = c.muted) },
                        onClick = { expanded = false },
                        modifier = Modifier.widthIn(min = 220.dp),
                    )
                }
            }
        }
        if (selected.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                selected.forEach { item ->
                    Row(
                        Modifier
                            .clip(AppShapes.chip)
                            .background(c.brandSoftOpaque)
                            .border(1.dp, c.brand.copy(alpha = 0.35f), AppShapes.chip)
                            .clickable(role = Role.Button) { toggleItem(item) }
                            .padding(start = 10.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Text(item, style = MaterialTheme.typography.labelMedium, color = c.brandStrong)
                        Icon(Lucide.X, tr("Remove"), Modifier.size(13.dp), tint = c.brandStrong)
                    }
                }
            }
        }
    }
}
