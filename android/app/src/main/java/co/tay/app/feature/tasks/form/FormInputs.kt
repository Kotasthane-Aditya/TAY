package co.tay.app.feature.tasks.form

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.feature.tasks.logic.PolishField
import co.tay.app.feature.tasks.logic.PolishRow
import co.tay.app.feature.tasks.logic.TaskFormLogic
import com.composables.icons.lucide.ArrowRight
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Cpu
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.X
import co.tay.app.core.i18n.tr

/** Chip editor: comma or the keyboard's Done adds a tag, tapping a chip removes it (web `TagInput`). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TagInput(value: List<String>, onChange: (List<String>) -> Unit, modifier: Modifier = Modifier, label: String? = tr("Tags")) {
    val c = TayTheme.colors
    var draft by rememberSaveable { mutableStateOf("") }
    fun commit(raw: String) {
        val next = TaskFormLogic.addTags(value, raw)
        if (next != value) onChange(next)
        draft = ""
    }
    FieldFrame(label, modifier, hint = tr("Press enter or comma to add a tag.")) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (value.isNotEmpty()) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    value.forEach { t ->
                        Row(
                            Modifier.minimumInteractiveComponentSize().clip(AppShapes.chip).background(c.brandSoftOpaque)
                                .clickable(role = Role.Button) { onChange(value - t) }
                                .semantics { contentDescription = tr("Remove tag {t}", "t" to t) }
                                .padding(start = 10.dp, end = 6.dp, top = 4.dp, bottom = 4.dp),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Text("#$t", style = MaterialTheme.typography.labelMedium, color = c.brandStrong)
                            Icon(Lucide.X, null, Modifier.size(14.dp), tint = c.brandStrong)
                        }
                    }
                }
            }
            TayTextField(
                draft, { v -> if (v.contains(',')) commit(v) else draft = v }, placeholder = if (value.size >= TaskFormLogic.MAX_TAGS) tr("Tag limit reached") else tr("Add a tag…"),
                enabled = value.size < TaskFormLogic.MAX_TAGS, imeAction = androidx.compose.ui.text.input.ImeAction.Done, onImeAction = { if (draft.isNotBlank()) commit(draft) },
            )
        }
    }
}

/** "AI suggestion" card: per-field current → suggested with Apply / Apply all / Undo / Dismiss. Nothing is saved from here. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PolishCard(
    provider: String,
    rows: List<PolishRow>,
    applied: Set<PolishField>,
    onApply: (PolishField) -> Unit,
    onApplyAll: () -> Unit,
    onUndo: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = TayTheme.colors
    val pending = rows.filter { it.field !in applied }
    Column(
        modifier.fillMaxWidth().clip(AppShapes.card).background(c.brandSoftOpaque.copy(alpha = 0.5f)).border(1.dp, c.brand.copy(alpha = 0.3f), AppShapes.card).padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Lucide.Sparkles, null, Modifier.size(18.dp), tint = c.brand)
            Text(tr("AI suggestion"), style = MaterialTheme.typography.titleSmall, color = c.fg)
            if (provider == "gemini") TayBadge(tr("Gemini"), tone = Tone.Brand, icon = Lucide.Sparkles) else TayBadge(tr("Basic extraction"), icon = Lucide.Cpu)
        }
        Text(
            when {
                rows.isEmpty() -> tr("Looks good already — the assistant has no changes to suggest.")
                pending.isEmpty() -> tr("All suggestions applied. Review the form, then save when ready.")
                else -> tr("{count, plural, one {# suggested change. Nothing is saved until you press Save.} other {# suggested changes. Nothing is saved until you press Save.}}", "count" to pending.size)
            },
            style = MaterialTheme.typography.bodySmall, color = c.muted,
        )
        rows.forEach { r ->
            val done = r.field in applied
            Column(Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface).padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(r.label, style = MaterialTheme.typography.labelSmall, color = c.subtle)
                if (!done) Text(r.current, style = MaterialTheme.typography.bodySmall, color = c.muted, textDecoration = TextDecoration.LineThrough, maxLines = 3)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
                    if (!done) Icon(Lucide.ArrowRight, tr("becomes"), Modifier.size(14.dp).padding(top = 3.dp), tint = c.subtle)
                    Text(r.suggested, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg)
                }
                if (done) TayBadge(tr("Applied"), tone = Tone.Success, icon = Lucide.Check)
                else TayButton(tr("Apply"), { onApply(r.field) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (applied.isNotEmpty()) TayButton(tr("Undo"), onUndo, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
            if (pending.isNotEmpty()) TayButton(tr("Apply all"), onApplyAll, size = ButtonSize.Sm, leadingIcon = Lucide.Check)
            TayButton(tr("Dismiss"), onDismiss, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.X)
        }
    }
}
