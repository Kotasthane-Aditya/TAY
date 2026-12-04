package co.tay.app.core.designsystem.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme

/**
 * A two-or-three option segmented control that fills its row with equal-width buttons and has exactly one selected
 * option (unlike [ChoiceChips], nothing can be deselected). Same colours as the chips: selected = brand soft fill, brand
 * border and bold brand-strong label.
 */
@Composable
fun <T> SegmentedControl(
    options: List<Option<T>>,
    selected: T,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = TayTheme.colors
    val inner = RoundedCornerShape(6.dp)
    Row(
        modifier.fillMaxWidth().height(44.dp).clip(AppShapes.control).background(c.surface).border(1.dp, c.border, AppShapes.control).padding(3.dp).selectableGroup(),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        options.forEach { o ->
            val on = o.value == selected
            Box(
                Modifier.weight(1f).fillMaxHeight().clip(inner)
                    .then(if (on) Modifier.background(c.brandSoftOpaque).border(1.dp, c.brand, inner) else Modifier)
                    .selectable(selected = on, enabled = o.enabled, role = Role.RadioButton, onClick = { if (!on) onSelect(o.value) })
                    .padding(horizontal = 6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    o.label, style = MaterialTheme.typography.labelLarge, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Medium,
                    color = if (on) c.brandStrong else c.muted, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center,
                )
            }
        }
    }
}
