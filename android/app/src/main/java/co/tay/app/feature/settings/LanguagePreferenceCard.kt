package co.tay.app.feature.settings

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CompactSearchField
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.I18n
import co.tay.app.core.i18n.LanguageEntry
import co.tay.app.core.i18n.tr
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Languages
import com.composables.icons.lucide.Lucide

/** Settings → Preferences: the interface-language chooser. Shows the current language and opens a list of all supported ones. */
@Composable
fun LanguagePreferenceCard(vm: LanguagePreferenceViewModel = hiltViewModel()) {
    val c = TayTheme.colors
    var open by remember { mutableStateOf(false) }
    val current = I18n.entry
    SettingsCard(
        tr("Language preference"),
        tr("Choose the language of menus, buttons and messages across the app. Your tasks and other content are not translated."),
    ) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Lucide.Languages, null, Modifier.size(24.dp), tint = c.brandStrong)
            Column(Modifier.weight(1f)) {
                Text(tr("Current language"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                Text(current.native, style = MaterialTheme.typography.titleMedium, color = c.fg)
                Text(current.english, style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
            TayButton(tr("Change language"), { open = true }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
        }
    }
    if (open) LanguageSheet(onDismiss = { open = false }, onChoose = { code -> vm.choose(code); open = false })
}

@Composable
private fun LanguageSheet(onDismiss: () -> Unit, onChoose: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    val q = query.trim().lowercase()
    val list = remember(q) { I18n.languages.filter { q.isEmpty() || it.native.lowercase().contains(q) || it.english.lowercase().contains(q) || it.code == q } }
    TayBottomSheet(onDismiss, title = tr("Language preference")) {
        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(tr("Select your preferred language. The whole app switches immediately."), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted)
            CompactSearchField(query, { query = it }, Modifier.fillMaxWidth(), placeholder = tr("Search languages"))
        }
        LazyColumn(Modifier.heightIn(max = 480.dp).padding(top = 8.dp)) {
            items(list, key = { it.code }) { l ->
                LanguageRow(l, selected = l.code == I18n.language) { onChoose(l.code) }
                TayDivider()
            }
            if (list.isEmpty()) item { Text(tr("No language matches your search."), Modifier.padding(24.dp), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted) }
        }
    }
}

@Composable
private fun LanguageRow(l: LanguageEntry, selected: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick)
            .semantics { role = Role.RadioButton; this.selected = selected; contentDescription = "${l.native}, ${l.english}" }
            .padding(horizontal = 16.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(l.native, style = MaterialTheme.typography.titleSmall, color = c.fg)
            Text(l.english, style = MaterialTheme.typography.bodySmall, color = c.muted)
        }
        if (l.partial) TayBadge(tr("Translation in progress"), tone = Tone.Warning)
        if (selected) Icon(Lucide.Check, tr("Selected"), Modifier.size(20.dp), tint = c.brandStrong)
    }
}
