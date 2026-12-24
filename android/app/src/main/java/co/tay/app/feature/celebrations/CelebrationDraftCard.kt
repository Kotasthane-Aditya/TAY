package co.tay.app.feature.celebrations

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentWidth
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.i18n.tr
import co.tay.app.feature.admin.people.CelebrationKind
import co.tay.app.feature.admin.people.KindIcon
import co.tay.app.feature.capture.ConfidencePill
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2

enum class CelebrationCardMode { Include, Remove }

/**
 * The form fields of one date: kind, name, day + month, optional year, optional note. Shared by the manual add/edit sheet,
 * the voice/typing review card and the capture review card. [errors] maps a field (name, month, day, year, note) to its message.
 */
@Composable
fun CelebrationFields(
    draft: CelebrationDraft,
    errors: Map<String, String>,
    onChange: ((CelebrationDraft) -> CelebrationDraft) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ChoiceChips(
            options = CelebrationKind.entries.map { Option(it, MyCelebrationRules.kindLabel(it), enabled = enabled) },
            selected = setOf(draft.kind), onToggle = { k -> onChange { it.copy(kind = k) } },
        )
        TayTextField(
            value = draft.name, onValueChange = { v -> onChange { it.copy(name = v) } }, label = tr("Name"), required = true, enabled = enabled,
            error = errors["name"], maxLength = MyCelebrationRules.MAX_NAME,
            placeholder = if (draft.kind == CelebrationKind.Birthday) tr("Whose birthday?") else tr("Whose anniversary?"),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            TayTextField(
                value = draft.day, onValueChange = { v -> onChange { it.copy(day = v.filter(Char::isDigit).take(2)) } }, label = tr("Day"), required = true,
                enabled = enabled, error = errors["day"], keyboardType = KeyboardType.Number, modifier = Modifier.weight(1f),
            )
            TayDropdown(
                options = (1..12).map { Option(it, MyCelebrationRules.monthName(it)) }, selected = draft.month, onSelected = { m -> onChange { it.copy(month = m) } },
                modifier = Modifier.weight(1.6f), label = tr("Month"), required = true, enabled = enabled, error = errors["month"], placeholder = tr("Month"),
            )
        }
        TayTextField(
            value = draft.year, onValueChange = { v -> onChange { it.copy(year = v.filter(Char::isDigit).take(4)) } }, label = tr("Year (optional)"), enabled = enabled,
            error = errors["year"], keyboardType = KeyboardType.Number,
            hint = if (errors["year"] == null) tr("Only used to show the age or the number of years.") else null,
        )
        TayTextField(
            value = draft.note, onValueChange = { v -> onChange { it.copy(note = v) } }, label = tr("Note (optional)"), enabled = enabled, error = errors["note"],
            maxLength = MyCelebrationRules.MAX_NOTE, placeholder = tr("e.g. send a gift"),
        )
    }
}

/**
 * An editable suggestion from the assistant (voice, typing, or the capture review), with the [CelebrationFields] inside.
 * [errors] are the server's messages; the local ones show once [showErrors] is set.
 */
@Composable
fun CelebrationDraftCard(
    draft: CelebrationDraft,
    index: Int,
    total: Int,
    onChange: ((CelebrationDraft) -> CelebrationDraft) -> Unit,
    modifier: Modifier = Modifier,
    mode: CelebrationCardMode = CelebrationCardMode.Include,
    onRemove: (() -> Unit)? = null,
    serverErrors: Map<String, String> = emptyMap(),
    disabled: Boolean = false,
    showErrors: Boolean = false,
) {
    val c = TayTheme.colors
    val errors = if (draft.include) serverErrors + (if (showErrors) MyCelebrationRules.issues(draft) else emptyMap()) else emptyMap()
    val title = MyCelebrationRules.kindLabel(draft.kind) + if (total > 1) " ${index + 1} / $total" else ""
    Column(modifier.fillMaxWidth().border(1.dp, c.border, AppShapes.card).background(c.surface, AppShapes.card)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    KindIcon(draft.kind, size = 20.dp)
                    Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                }
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    Icon(Lucide.Sparkles, null, Modifier.size(14.dp), tint = c.brandStrong)
                    Text(tr("AI suggested"), style = MaterialTheme.typography.labelMedium, color = c.brandStrong, maxLines = 1)
                }
            }
            when (mode) {
                CelebrationCardMode.Include -> Row(Modifier.wrapContentWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(
                        checked = draft.include,
                        onCheckedChange = { v -> onChange { it.copy(include = v) } },
                        enabled = !disabled,
                        colors = CheckboxDefaults.colors(checkedColor = c.brand),
                    )
                    Text(tr("Include"), style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 1)
                }
                CelebrationCardMode.Remove -> onRemove?.let { TayIconButton(Lucide.Trash2, tr("Remove"), it, enabled = !disabled) }
            }
        }
        Column(Modifier.fillMaxWidth().padding(16.dp).alpha(if (draft.include) 1f else 0.5f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!draft.include) Text(tr("Excluded. This date won't be saved."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            if (draft.heard.isNotBlank()) Text(tr("Heard: “{text}”", "text" to draft.heard), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            draft.confidence?.let { ConfidencePill(it) }
            CelebrationFields(draft, errors, onChange, enabled = !disabled && draft.include)
        }
    }
}
