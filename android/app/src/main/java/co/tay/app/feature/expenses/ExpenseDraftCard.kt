package co.tay.app.feature.expenses

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.feature.capture.ConfidenceLevel
import co.tay.app.feature.capture.ConfidencePill
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2
import java.time.LocalDate

enum class DraftCardMode { Include, Remove }

/** Category choices for [type]. Expense pickers never contain income categories and vice versa. */
fun categoryOptions(type: EntryType): List<Option<ExpenseCategory>> = ExpenseCategory.forType(type).map { Option(it, it.fullLabel()) }

/** Quick-add / voice drafts only ever produce expenses. */
val EXPENSE_CATEGORY_OPTIONS: List<Option<ExpenseCategory>> = categoryOptions(EntryType.Expense)
val INCOME_CATEGORY_OPTIONS: List<Option<ExpenseCategory>> = categoryOptions(EntryType.Income)

/**
 * Editable expense suggestion (from voice/text intake or the quick-add bar). [onEdit] receives the corrected field (or
 * null for non-AI fields such as Include) and a transform; the owner applies it with [ExpenseDraft.edited].
 */
@Composable
fun ExpenseDraftCard(
    draft: ExpenseDraft,
    index: Int,
    total: Int,
    onEdit: (ExpenseField?, (ExpenseDraft) -> ExpenseDraft) -> Unit,
    modifier: Modifier = Modifier,
    mode: DraftCardMode = DraftCardMode.Include,
    onRemove: (() -> Unit)? = null,
    serverErrors: Map<String, String> = emptyMap(),
    disabled: Boolean = false,
    showErrors: Boolean = false,
) {
    val c = TayTheme.colors
    val local = if (draft.include && showErrors) draft.issues else emptyMap()
    fun err(f: ExpenseField): String? = if (!draft.include) null else serverErrors[f.wire] ?: local[f]
    fun edited(f: ExpenseField) = f in draft.corrections
    val o = draft.original
    val lowAmount = o.amount.confidence < ConfidenceLevel.LOW_THRESHOLD && !edited(ExpenseField.Amount)
    val fieldsEnabled = !disabled && draft.include
    val title = "Expense" + if (total > 1) " ${index + 1} of $total" else ""

    Column(modifier.fillMaxWidth().border(1.dp, c.border, AppShapes.card).background(c.surface, AppShapes.card)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                CategoryIcon(draft.category, size = 28.dp)
                Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg, modifier = Modifier.semantics { heading() })
                Icon(Lucide.Sparkles, contentDescription = null, tint = c.brandStrong, modifier = Modifier.size(14.dp))
                Text("AI suggested", style = MaterialTheme.typography.labelMedium, color = c.brandStrong)
            }
            when (mode) {
                DraftCardMode.Include -> TayCheckboxRow(draft.include, { v -> onEdit(null) { it.copy(include = v) } }, "Include", enabled = !disabled)
                DraftCardMode.Remove -> onRemove?.let { TayIconButton(Lucide.Trash2, "Remove expense ${index + 1}", it, enabled = !disabled) }
            }
        }
        Column(Modifier.fillMaxWidth().padding(16.dp).alpha(if (draft.include) 1f else 0.5f), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (!draft.include) Text("Excluded. This expense won't be saved.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            if (draft.sourceText.isNotBlank()) {
                Text("Heard: “${draft.sourceText}”", style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            FieldFrame(null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("Amount", style = MaterialTheme.typography.labelLarge, color = c.fg)
                    if (!edited(ExpenseField.Amount)) ConfidencePill(o.amount.confidence) else TayBadge("Edited", tone = Tone.Info)
                }
            }
            TayTextField(
                value = draft.amount,
                onValueChange = { v -> onEdit(ExpenseField.Amount) { it.copy(amount = v) } },
                placeholder = "0",
                required = true,
                enabled = fieldsEnabled,
                error = err(ExpenseField.Amount),
                hint = when {
                    lowAmount -> "Please check the amount"
                    draft.currency != "INR" -> "Currency: ${draft.currency}"
                    else -> null
                },
                keyboardType = KeyboardType.Decimal,
                leadingIcon = null,
                trailing = { Text(ExpenseRules.currencySymbol(draft.currency), style = MaterialTheme.typography.labelLarge, color = c.muted) },
                modifier = Modifier.semantics { contentDescription = "Amount in ${draft.currency}" },
            )
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Bottom) {
                TayDropdown(
                    options = EXPENSE_CATEGORY_OPTIONS, selected = draft.category,
                    onSelected = { v -> onEdit(ExpenseField.Category) { it.copy(category = v) } },
                    modifier = Modifier.weight(1f), label = "Category", enabled = fieldsEnabled,
                )
            }
            TayTextField(
                value = draft.description, onValueChange = { v -> onEdit(ExpenseField.Description) { it.copy(description = v) } },
                label = "Description", required = true, enabled = fieldsEnabled, error = err(ExpenseField.Description), maxLength = 200,
            )
            DateField(
                value = runCatching { LocalDate.parse(draft.spentOn) }.getOrNull(),
                onChange = { d -> onEdit(ExpenseField.SpentOn) { it.copy(spentOn = d?.toString().orEmpty()) } },
                label = "Date", required = true, clearable = false, maxDate = LocalDate.now(),
                error = err(ExpenseField.SpentOn),
            )
            TayTextField(
                value = draft.merchant, onValueChange = { v -> onEdit(ExpenseField.Merchant) { it.copy(merchant = v) } },
                label = "Merchant", placeholder = "Optional", enabled = fieldsEnabled, maxLength = 120,
                error = if (draft.include) serverErrors["merchant"] else null,
                hint = draft.paymentMethod?.takeIf { it.isNotBlank() }?.let { "Paid by $it" },
            )
        }
    }
}
