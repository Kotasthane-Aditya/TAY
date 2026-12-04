package co.tay.app.core.designsystem.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.material3.IconButton
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DisplayMode
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuAnchorType
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextFieldColors
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.utilities.Format
import com.composables.icons.lucide.CalendarDays
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Eye
import com.composables.icons.lucide.EyeOff
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Search
import com.composables.icons.lucide.X
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import co.tay.app.core.i18n.tr

@Composable
private fun tayFieldColors(error: Boolean): TextFieldColors {
    val c = TayTheme.colors
    return TextFieldDefaults.colors(
        focusedContainerColor = c.surface, unfocusedContainerColor = c.surface, disabledContainerColor = c.surface2, errorContainerColor = c.surface,
        focusedIndicatorColor = if (error) c.danger else c.brand, unfocusedIndicatorColor = if (error) c.danger else c.border,
        disabledIndicatorColor = c.border, errorIndicatorColor = c.danger,
        focusedTextColor = c.fg, unfocusedTextColor = c.fg, disabledTextColor = c.muted, errorTextColor = c.fg,
        cursorColor = c.brand, errorCursorColor = c.danger,
        focusedPlaceholderColor = c.subtle, unfocusedPlaceholderColor = c.subtle,
        focusedLeadingIconColor = c.subtle, unfocusedLeadingIconColor = c.subtle,
        focusedTrailingIconColor = c.subtle, unfocusedTrailingIconColor = c.subtle,
    )
}

/** Label above, hint/error below: the web `Field` wrapper. Merges semantics so TalkBack reads label, value and error together. */
@Composable
fun FieldFrame(
    label: String?,
    modifier: Modifier = Modifier,
    required: Boolean = false,
    hint: String? = null,
    error: String? = null,
    content: @Composable () -> Unit,
) {
    val c = TayTheme.colors
    Column(modifier.fillMaxWidth().semantics(mergeDescendants = true) { if (error != null) error(error) }, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label != null) {
            Row {
                Text(label, style = MaterialTheme.typography.labelLarge, color = c.fg)
                if (required) Text(" *", style = MaterialTheme.typography.labelLarge, color = c.danger)
            }
        }
        content()
        when {
            error != null -> Text(error, style = MaterialTheme.typography.bodySmall, color = c.danger)
            hint != null -> Text(hint, style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}

@Composable
fun TayTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String? = null,
    hint: String? = null,
    error: String? = null,
    required: Boolean = false,
    leadingIcon: ImageVector? = null,
    trailing: @Composable (() -> Unit)? = null,
    singleLine: Boolean = true,
    minLines: Int = 1,
    maxLines: Int = if (singleLine) 1 else 6,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Next,
    onImeAction: (() -> Unit)? = null,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    maxLength: Int? = null,
) {
    FieldFrame(label, modifier, required, hint, error) {
        OutlinedTextField(
            value = value,
            onValueChange = { v -> onValueChange(if (maxLength != null) v.take(maxLength) else v) },
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            enabled = enabled, readOnly = readOnly, isError = error != null,
            // A one-line field never grows a second line for its hint: a long placeholder is cut with "…" instead.
            placeholder = placeholder?.let { { if (singleLine) Text(it, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis) else Text(it) } },
            leadingIcon = leadingIcon?.let { { Icon(it, null, Modifier.size(18.dp)) } },
            trailingIcon = trailing,
            singleLine = singleLine, minLines = minLines, maxLines = maxLines,
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = imeAction),
            // Only override when a handler is given; otherwise keep the default behaviour (IME "Next" moves focus).
            keyboardActions = if (onImeAction != null) KeyboardActions(onAny = { onImeAction() }) else KeyboardActions.Default,
            visualTransformation = visualTransformation,
            shape = AppShapes.control,
            colors = tayFieldColors(error != null),
            textStyle = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
fun PasswordField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = tr("Password"),
    error: String? = null,
    hint: String? = null,
    imeAction: ImeAction = ImeAction.Done,
    onImeAction: (() -> Unit)? = null,
) {
    var visible by remember { mutableStateOf(false) }
    TayTextField(
        value, onValueChange, modifier, label = label, error = error, hint = hint, required = true,
        keyboardType = KeyboardType.Password, imeAction = imeAction, onImeAction = onImeAction,
        visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
        trailing = {
            TayIconButton(if (visible) Lucide.EyeOff else Lucide.Eye, if (visible) tr("Hide password") else tr("Show password"), { visible = !visible })
        },
    )
}

@Composable
fun SearchField(value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier, placeholder: String = tr("Search")) {
    TayTextField(
        value, onValueChange, modifier, placeholder = placeholder, leadingIcon = Lucide.Search, imeAction = ImeAction.Search,
        trailing = if (value.isNotEmpty()) ({ TayIconButton(Lucide.X, tr("Clear search"), { onValueChange("") }) }) else null,
    )
}

/**
 * A slim (40dp) single-line search box for list headers where vertical space matters. The placeholder never wraps: it is
 * cut with an ellipsis instead. Same look as [SearchField] (surface, border, brand focus ring, clear button).
 */
@Composable
fun CompactSearchField(value: String, onValueChange: (String) -> Unit, modifier: Modifier = Modifier, placeholder: String = tr("Search")) {
    val c = TayTheme.colors
    val interaction = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val text = MaterialTheme.typography.bodyMedium
    Row(
        modifier.height(40.dp).clip(AppShapes.control).background(c.surface).border(if (focused) 2.dp else 1.dp, if (focused) c.brand else c.border, AppShapes.control),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Lucide.Search, null, Modifier.padding(start = 12.dp, end = 8.dp).size(18.dp), tint = c.subtle)
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
            if (value.isEmpty()) Text(placeholder, style = text, color = c.subtle, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            androidx.compose.foundation.text.BasicTextField(
                value = value, onValueChange = onValueChange, modifier = Modifier.fillMaxWidth().semantics { contentDescription = placeholder },
                singleLine = true, textStyle = text.copy(color = c.fg), cursorBrush = androidx.compose.ui.graphics.SolidColor(c.brand),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), interactionSource = interaction,
            )
        }
        if (value.isNotEmpty()) {
            IconButton(onClick = { onValueChange("") }, Modifier.size(40.dp)) { Icon(Lucide.X, tr("Clear search"), Modifier.size(18.dp), tint = c.subtle) }
        } else Spacer(Modifier.width(12.dp))
    }
}

data class Option<T>(val value: T, val label: String, val enabled: Boolean = true, val hint: String? = null)

/** Single-select dropdown (web `Select`). For long lists use [TayPickerField]. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun <T> TayDropdown(
    options: List<Option<T>>,
    selected: T?,
    onSelected: (T) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = tr("Select…"),
    error: String? = null,
    hint: String? = null,
    required: Boolean = false,
    enabled: Boolean = true,
) {
    var expanded by remember { mutableStateOf(false) }
    val current = options.firstOrNull { it.value == selected }
    FieldFrame(label, modifier, required, hint, error) {
        ExposedDropdownMenuBox(expanded = expanded && enabled, onExpandedChange = { if (enabled) expanded = it }) {
            OutlinedTextField(
                value = current?.label.orEmpty(), onValueChange = {}, readOnly = true, enabled = enabled, isError = error != null,
                placeholder = { Text(placeholder) },
                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded) },
                modifier = Modifier.menuAnchor(ExposedDropdownMenuAnchorType.PrimaryNotEditable).fillMaxWidth().heightIn(min = 48.dp),
                shape = AppShapes.control, colors = tayFieldColors(error != null), textStyle = MaterialTheme.typography.bodyMedium, singleLine = true,
            )
            ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                options.forEach { o ->
                    DropdownMenuItem(
                        text = { Column { Text(o.label, style = MaterialTheme.typography.bodyMedium); o.hint?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle) } } },
                        onClick = { onSelected(o.value); expanded = false }, enabled = o.enabled,
                        trailingIcon = if (o.value == selected) ({ Icon(Lucide.Check, null, Modifier.size(16.dp)) }) else null,
                    )
                }
            }
        }
    }
}

/**
 * A field that opens a searchable bottom sheet to pick one or many items. Use it for people, categories, teams and any
 * list that can be long (dropdown menus do not scale and are awkward with the keyboard).
 */
@Composable
fun <T> TayPickerField(
    options: List<Option<T>>,
    selected: Set<T>,
    onChange: (Set<T>) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = tr("Select…"),
    multi: Boolean = true,
    error: String? = null,
    hint: String? = null,
    required: Boolean = false,
    enabled: Boolean = true,
    sheetTitle: String = label ?: tr("Select"),
) {
    var open by remember { mutableStateOf(false) }
    val summary = options.filter { it.value in selected }.joinToString(", ") { it.label }
    FieldFrame(label, modifier, required, hint, error) {
        PickerBox(summary.ifEmpty { placeholder }, summary.isEmpty(), error != null, enabled) { open = true }
    }
    if (open) {
        PickerSheet(sheetTitle, options, selected, multi, { open = false }) { onChange(it) }
    }
}

@Composable
private fun PickerBox(text: String, isPlaceholder: Boolean, hasError: Boolean, enabled: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp)
            .then(Modifier.semantics { role = Role.DropdownList })
            .clickable(enabled = enabled, onClick = onClick)
            .fieldBorder(if (hasError) c.danger else c.border)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = if (isPlaceholder) c.subtle else c.fg, maxLines = 2)
        Icon(Lucide.ChevronDown, null, Modifier.size(18.dp), tint = c.subtle)
    }
}

private fun Modifier.fieldBorder(color: androidx.compose.ui.graphics.Color): Modifier =
    this.border(BorderStroke(1.dp, color), AppShapes.control)

@Composable
private fun <T> PickerSheet(title: String, options: List<Option<T>>, selected: Set<T>, multi: Boolean, onDismiss: () -> Unit, onChange: (Set<T>) -> Unit) {
    var query by remember { mutableStateOf("") }
    var draft by remember { mutableStateOf(selected) }
    TayBottomSheet(onDismiss = onDismiss, title = title) {
        if (options.size > 7) SearchField(query, { query = it }, Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        val shown = options.filter { it.label.contains(query, ignoreCase = true) }
        LazyColumn(Modifier.weight(1f, fill = false).imePadding()) {
            items(shown, key = { it.label + it.value.hashCode() }) { o ->
                val on = o.value in draft
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 52.dp)
                        .clickable(enabled = o.enabled, role = if (multi) Role.Checkbox else Role.RadioButton) {
                            draft = if (multi) (if (on) draft - o.value else draft + o.value) else setOf(o.value)
                            if (!multi) { onChange(draft); onDismiss() }
                        }
                        .semantics { this.selected = on }
                        .padding(horizontal = 16.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (multi) Checkbox(on, null, colors = CheckboxDefaults.colors(checkedColor = TayTheme.colors.brand))
                    Column(Modifier.weight(1f)) {
                        Text(o.label, style = MaterialTheme.typography.bodyMedium, color = if (o.enabled) TayTheme.colors.fg else TayTheme.colors.subtle)
                        o.hint?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle) }
                    }
                    if (!multi && on) Icon(Lucide.Check, null, Modifier.size(18.dp), tint = TayTheme.colors.brand)
                }
            }
            if (shown.isEmpty()) item { Text(tr("No matches"), Modifier.padding(16.dp), color = TayTheme.colors.subtle, style = MaterialTheme.typography.bodyMedium) }
        }
        if (multi) {
            Row(Modifier.fillMaxWidth().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton(tr("Clear"), { draft = emptySet() }, Modifier.weight(1f), variant = ButtonVariant.Outline)
                TayButton(tr("Done"), { onChange(draft); onDismiss() }, Modifier.weight(1f))
            }
        }
    }
}

@Composable
fun TaySwitchRow(checked: Boolean, onCheckedChange: (Boolean) -> Unit, label: String, modifier: Modifier = Modifier, description: String? = null, enabled: Boolean = true) {
    val c = TayTheme.colors
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp)
            .clickable(enabled = enabled, role = Role.Switch) { onCheckedChange(!checked) }
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.labelLarge, color = c.fg)
            description?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
        }
        Switch(
            checked, null, enabled = enabled,
            colors = SwitchDefaults.colors(checkedTrackColor = c.brand, checkedThumbColor = c.brandFg, uncheckedTrackColor = c.surface3, uncheckedThumbColor = c.surface, uncheckedBorderColor = c.borderStrong),
        )
    }
}

@Composable
fun TayCheckboxRow(checked: Boolean, onCheckedChange: (Boolean) -> Unit, label: String, modifier: Modifier = Modifier, description: String? = null, enabled: Boolean = true) {
    val c = TayTheme.colors
    Row(
        modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(enabled = enabled, role = Role.Checkbox) { onCheckedChange(!checked) },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Checkbox(checked, null, enabled = enabled, colors = CheckboxDefaults.colors(checkedColor = c.brand, checkmarkColor = c.brandFg))
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium, color = c.fg)
            description?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
        }
    }
}

/** Wrapping row of single- or multi-select chips (priority, status, filters). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun <T> ChoiceChips(
    options: List<Option<T>>,
    selected: Set<T>,
    onToggle: (T) -> Unit,
    modifier: Modifier = Modifier,
    scrollable: Boolean = false,
) {
    val c = TayTheme.colors
    val chip: @Composable (Option<T>) -> Unit = { o ->
        val on = o.value in selected
        FilterChip(
            selected = on, onClick = { onToggle(o.value) }, label = { Text(o.label, style = MaterialTheme.typography.labelMedium) }, enabled = o.enabled,
            shape = AppShapes.chip,
            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = c.brandSoftOpaque, selectedLabelColor = c.brandStrong, containerColor = c.surface, labelColor = c.muted),
            border = FilterChipDefaults.filterChipBorder(enabled = true, selected = on, borderColor = c.border, selectedBorderColor = c.brand),
        )
    }
    if (scrollable) Row(modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) { options.forEach { chip(it) } }
    else FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { options.forEach { chip(it) } }
}

/** Date picker field. Value is `YYYY-MM-DD`, or null. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateField(
    value: LocalDate?,
    onChange: (LocalDate?) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = tr("Select date"),
    error: String? = null,
    hint: String? = null,
    required: Boolean = false,
    clearable: Boolean = true,
    minDate: LocalDate? = null,
    maxDate: LocalDate? = null,
) {
    var open by remember { mutableStateOf(false) }
    FieldFrame(label, modifier, required, hint, error) {
        TextLikeBox(value?.let { Format.dateOnly(it) } ?: placeholder, value == null, error != null, onClick = { open = true }, onClear = if (clearable && value != null) ({ onChange(null) }) else null)
    }
    if (open) {
        val state = rememberDatePickerState(
            initialSelectedDateMillis = (value ?: LocalDate.now()).atStartOfDay(ZoneId.of("UTC")).toInstant().toEpochMilli(),
            selectableDates = object : androidx.compose.material3.SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean {
                    val d = Instant.ofEpochMilli(utcTimeMillis).atZone(ZoneId.of("UTC")).toLocalDate()
                    return (minDate == null || !d.isBefore(minDate)) && (maxDate == null || !d.isAfter(maxDate))
                }
            },
            initialDisplayMode = DisplayMode.Picker,
        )
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton({
                    state.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneId.of("UTC")).toLocalDate()) }
                    open = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton({ open = false }) { Text(tr("Cancel")) } },
        ) { DatePicker(state) }
    }
}

/** Date + time field. Value is a local date-time; convert with [Format.toIso] / [Format.toLocalDateTime]. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateTimeField(
    value: LocalDateTime?,
    onChange: (LocalDateTime?) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String = tr("Select date & time"),
    error: String? = null,
    hint: String? = null,
    required: Boolean = false,
    clearable: Boolean = true,
) {
    var step by remember { mutableStateOf(0) } // 0 closed, 1 date, 2 time
    var pickedDate by remember { mutableStateOf<LocalDate?>(null) }
    val text = value?.let { Format.date(Format.toIso(it), withTime = true) } ?: placeholder
    FieldFrame(label, modifier, required, hint, error) {
        TextLikeBox(text, value == null, error != null, onClick = { pickedDate = value?.toLocalDate() ?: LocalDate.now(); step = 1 }, onClear = if (clearable && value != null) ({ onChange(null) }) else null)
    }
    if (step == 1) {
        val state = rememberDatePickerState(initialSelectedDateMillis = (pickedDate ?: LocalDate.now()).atStartOfDay(ZoneId.of("UTC")).toInstant().toEpochMilli())
        DatePickerDialog(
            onDismissRequest = { step = 0 },
            confirmButton = { TextButton({ state.selectedDateMillis?.let { pickedDate = Instant.ofEpochMilli(it).atZone(ZoneId.of("UTC")).toLocalDate(); step = 2 } }) { Text(tr("Next")) } },
            dismissButton = { TextButton({ step = 0 }) { Text(tr("Cancel")) } },
        ) { DatePicker(state) }
    }
    if (step == 2) {
        val t = value?.toLocalTime() ?: LocalTime.of(17, 0)
        val state = rememberTimePickerState(t.hour, t.minute, is24Hour = android.text.format.DateFormat.is24HourFormat(androidx.compose.ui.platform.LocalContext.current))
        AlertDialog(
            onDismissRequest = { step = 0 },
            confirmButton = { TextButton({ pickedDate?.let { onChange(LocalDateTime.of(it, LocalTime.of(state.hour, state.minute))) }; step = 0 }) { Text("OK") } },
            dismissButton = { TextButton({ step = 1 }) { Text(tr("Back")) } },
            text = { Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { TimePicker(state) } },
        )
    }
}

@Composable
private fun TextLikeBox(text: String, isPlaceholder: Boolean, hasError: Boolean, onClick: () -> Unit, onClear: (() -> Unit)?) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button, onClick = onClick)
            .fieldBorder(if (hasError) c.danger else c.border).padding(start = 14.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Lucide.CalendarDays, null, Modifier.size(18.dp), tint = c.subtle)
        Text(text, Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 10.dp), style = MaterialTheme.typography.bodyMedium, color = if (isPlaceholder) c.subtle else c.fg)
        if (onClear != null) TayIconButton(Lucide.X, tr("Clear"), onClear) else Box(Modifier.size(10.dp))
    }
}

