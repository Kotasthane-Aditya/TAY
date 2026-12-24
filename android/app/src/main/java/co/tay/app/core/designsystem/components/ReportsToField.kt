package co.tay.app.core.designsystem.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.i18n.tr
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DirectoryEntry
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide

fun buildReportRoleSuggestions(
    meId: String?,
    designations: List<Designation>,
    people: List<DirectoryEntry>,
): List<String> {
    val seen = HashSet<String>()
    val out = mutableListOf<String>()
    fun add(raw: String?) {
        val s = raw?.trim()?.takeIf { it.isNotEmpty() } ?: return
        if (seen.add(s.lowercase())) out += s
    }
    designations.forEach { add(it.name) }
    people.filter { it.id != meId }.forEach { add(it.jobRole) }
    people.filter { it.id != meId }.forEach { add(it.designationName) }
    people.filter { it.id != meId }.forEach { add(it.name) }
    return out
}

@Composable
fun ReportsToField(
    value: String,
    onValueChange: (String) -> Unit,
    suggestions: List<String>,
    label: String,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    placeholder: String? = null,
    maxLength: Int = 160,
) {
    val c = TayTheme.colors
    var expanded by remember { mutableStateOf(false) }
    val q = value.trim().lowercase()
    val matches = remember(q, suggestions) {
        if (q.isEmpty()) suggestions else suggestions.filter { it.lowercase().contains(q) }
    }
    Box(modifier.fillMaxWidth()) {
        TayTextField(
            value = value,
            onValueChange = onValueChange,
            label = label,
            required = required,
            placeholder = placeholder,
            maxLength = maxLength,
            trailing = {
                IconButton(onClick = { expanded = !expanded }) {
                    Icon(Lucide.ChevronDown, tr("Existing roles"), Modifier.size(18.dp), tint = c.muted)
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
                val active = option.lowercase() == q
                DropdownMenuItem(
                    text = { Text(option, style = MaterialTheme.typography.bodyMedium, color = if (active) c.brandStrong else c.fg) },
                    trailingIcon = { if (active) Icon(Lucide.Check, null, Modifier.size(16.dp), tint = c.brandStrong) },
                    onClick = {
                        onValueChange(option)
                        expanded = false
                    },
                    modifier = Modifier.widthIn(min = 220.dp),
                )
            }
            if (q.isNotEmpty() && matches.none { it.lowercase() == q }) {
                DropdownMenuItem(
                    text = { Text(tr("Use “{value}”", "value" to value.trim()), style = MaterialTheme.typography.bodyMedium, color = c.brandStrong) },
                    onClick = { expanded = false },
                    modifier = Modifier.widthIn(min = 220.dp),
                )
            } else if (matches.isEmpty()) {
                DropdownMenuItem(
                    text = { Text(tr("Type a role or name manually"), style = MaterialTheme.typography.bodySmall, color = c.muted) },
                    onClick = { expanded = false },
                    modifier = Modifier.widthIn(min = 220.dp),
                )
            }
        }
    }
}
