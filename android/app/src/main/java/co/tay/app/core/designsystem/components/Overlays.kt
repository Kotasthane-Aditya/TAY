package co.tay.app.core.designsystem.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.i18n.tr

/** Yes/no confirmation. Mark destructive actions with [destructive] (red button). */
@Composable
fun ConfirmDialog(
    title: String,
    message: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    dismissLabel: String = tr("Cancel"),
    destructive: Boolean = false,
    loading: Boolean = false,
) {
    val c = TayTheme.colors
    AlertDialog(
        onDismissRequest = { if (!loading) onDismiss() },
        modifier = modifier,
        shape = AppShapes.dialog,
        containerColor = c.surface,
        title = { Text(title, style = MaterialTheme.typography.titleMedium, color = c.fg) },
        text = { Text(message, style = MaterialTheme.typography.bodyMedium, color = c.muted) },
        confirmButton = { TayButton(confirmLabel, onConfirm, variant = if (destructive) ButtonVariant.Danger else ButtonVariant.Primary, loading = loading) },
        dismissButton = { TayButton(dismissLabel, onDismiss, variant = ButtonVariant.Ghost, enabled = !loading) },
    )
}

/**
 * Form dialog (web `Modal`). Content scrolls, so it stays usable with the keyboard open, large fonts, and landscape.
 */
@Composable
fun TayDialog(
    title: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    confirmLabel: String? = null,
    onConfirm: (() -> Unit)? = null,
    confirmEnabled: Boolean = true,
    loading: Boolean = false,
    dismissLabel: String = tr("Cancel"),
    content: @Composable ColumnScope.() -> Unit,
) {
    val c = TayTheme.colors
    AlertDialog(
        onDismissRequest = { if (!loading) onDismiss() },
        modifier = modifier,
        properties = DialogProperties(usePlatformDefaultWidth = false),
        shape = AppShapes.dialog,
        containerColor = c.surface,
        title = { Text(title, style = MaterialTheme.typography.titleMedium, color = c.fg, modifier = Modifier.semantics { heading() }) },
        text = { Column(Modifier.verticalScroll(rememberScrollState()).imePadding(), verticalArrangement = Arrangement.spacedBy(12.dp), content = content) },
        confirmButton = { if (confirmLabel != null && onConfirm != null) TayButton(confirmLabel, onConfirm, enabled = confirmEnabled, loading = loading) },
        dismissButton = { TayButton(dismissLabel, onDismiss, variant = ButtonVariant.Ghost, enabled = !loading) },
    )
}

/** Modal bottom sheet with a title; content is laid out in a Column (use `Modifier.weight(1f, fill = false)` for lists). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TayBottomSheet(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val c = TayTheme.colors
    ModalBottomSheet(
        onDismissRequest = onDismiss,
        modifier = modifier,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        shape = AppShapes.sheet,
        containerColor = c.surface,
        contentColor = c.fg,
    ) {
        Column(Modifier.navigationBarsPadding()) {
            title?.let { Text(it, Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { heading() }, style = MaterialTheme.typography.titleMedium, color = c.fg) }
            content()
        }
    }
}

