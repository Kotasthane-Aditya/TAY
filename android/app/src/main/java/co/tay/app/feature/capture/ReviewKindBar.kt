package co.tay.app.feature.capture

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.graphics.vector.ImageVector
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.Tone
import com.composables.icons.lucide.Banknote
import com.composables.icons.lucide.Cake
import com.composables.icons.lucide.ListChecks
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.PartyPopper
import com.composables.icons.lucide.Wallet

fun ItemKind.icon(): ImageVector = when (this) {
    ItemKind.Task -> Lucide.ListChecks
    ItemKind.Expense -> Lucide.Wallet
    ItemKind.Income -> Lucide.Banknote
    ItemKind.Birthday -> Lucide.Cake
    ItemKind.Anniversary -> Lucide.PartyPopper
}

fun ItemKind.tone(): Tone = when (this) {
    ItemKind.Task -> Tone.Brand
    ItemKind.Expense -> Tone.Warning
    ItemKind.Income -> Tone.Success
    ItemKind.Birthday, ItemKind.Anniversary -> Tone.Info
}

/**
 * The kind of one captured item: a badge that says what it will be saved as, and chips to change it (Task, Expense, Income,
 * Birthday, Anniversary) when the assistant guessed wrong. Shown above every card of the review until the item is saved.
 */
@Composable
fun KindBar(kind: ItemKind, onChange: (ItemKind) -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true) {
    val c = TayTheme.colors
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TayBadge("${kind.label} · saved to ${kind.destination.label}", tone = kind.tone(), icon = kind.icon())
        }
        Text("Not right? Change what this is:", style = MaterialTheme.typography.labelMedium, color = c.subtle)
        ChoiceChips(
            options = ItemKind.entries.map { Option(it, it.label, enabled = enabled) },
            selected = setOf(kind),
            onToggle = { if (it != kind) onChange(it) },
            modifier = Modifier.semantics { contentDescription = "Kind of item" },
        )
    }
}
