package co.tay.app.feature.admin.org

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.contrastOn
import co.tay.app.core.designsystem.parseHexColor
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Lucide
import co.tay.app.core.i18n.tr

/**
 * Colour field: preset swatches plus a `#rrggbb` input (web swatch row + hex input). [value] is the text as typed and may be
 * invalid while editing; [error] is shown under the field.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ColorPickerField(
    value: String,
    onValueChange: (String) -> Unit,
    swatches: List<String>,
    modifier: Modifier = Modifier,
    label: String = tr("Colour"),
    error: String? = null,
    hint: String? = null,
) {
    val c = TayTheme.colors
    FieldFrame(label, modifier, error = error, hint = hint) {
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            swatches.forEach { s ->
                val on = value.equals(s, ignoreCase = true)
                // 48 dp touch target around a 32 dp swatch.
                Box(
                    Modifier.size(48.dp).clickable(role = Role.RadioButton) { onValueChange(s) }.semantics { selected = on; contentDescription = tr("Colour {s}", "s" to s) },
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        Modifier.size(32.dp).clip(CircleShape).background(parseHexColor(s)).then(if (on) Modifier.border(BorderStroke(2.dp, c.fg), CircleShape) else Modifier),
                        contentAlignment = Alignment.Center,
                    ) { if (on) Icon(Lucide.Check, null, Modifier.size(16.dp), tint = contrastOn(parseHexColor(s))) }
                }
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(40.dp).clip(CircleShape).background(parseHexColor(value)).border(BorderStroke(1.dp, c.border), CircleShape).semantics { contentDescription = tr("Selected colour") })
            TayTextField(value, onValueChange, Modifier.weight(1f), placeholder = "#4f46e5", keyboardType = KeyboardType.Ascii, maxLength = 7, error = null)
        }
    }
}

