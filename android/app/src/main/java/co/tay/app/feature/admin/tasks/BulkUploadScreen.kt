package co.tay.app.feature.admin.tasks

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.InlineLoader
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.export.ExportFileSheet
import co.tay.app.core.export.ExportedFile
import co.tay.app.core.utilities.Format
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Download
import com.composables.icons.lucide.FileSpreadsheet
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.RotateCcw
import com.composables.icons.lucide.Upload

@Composable
fun BulkUploadScreen(onBack: () -> Unit, onViewTasks: () -> Unit, vm: BulkUploadViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    var exported by remember { mutableStateOf<ExportedFile?>(null) }
    LaunchedEffect(vm) { vm.effects.collect { if (it is BulkUploadEffect.Exported) exported = it.file } }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { vm.pickFile(it) }

    ScreenScaffold(title = "Bulk upload", onBack = onBack) { padding ->
        ContentWidth {
            BulkUploadContent(
                state = state, modifier = Modifier.fillMaxSize().padding(padding),
                onChoose = { picker.launch(BulkImport.OPEN_MIME_TYPES) }, vm = vm, onViewTasks = onViewTasks,
            )
        }
    }
    exported?.let { f ->
        ExportFileSheet(f, { vm.openIntent(f) }, { vm.shareIntent(f) }, { vm.saveTo(f, it) }, vm::notifyError) { exported = null }
    }
}

private val STEP_NAMES = listOf("Template", "Upload", "Validate", "Import")

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BulkUploadContent(state: BulkUploadState, modifier: Modifier, onChoose: () -> Unit, vm: BulkUploadViewModel, onViewTasks: () -> Unit) {
    val c = TayTheme.colors
    val (visible, filteredTotal) = state.visibleDrafts()
    LazyColumn(modifier, contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            val step = state.step.coerceAtMost(4)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Step $step of 4 · ${STEP_NAMES[step - 1]}", style = MaterialTheme.typography.labelLarge, color = c.fg)
                LinearProgressIndicator(progress = { (if (state.step > 4) 4 else state.step) / 4f }, Modifier.fillMaxWidth(), color = c.brand, trackColor = c.surface3)
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader("1. Get the template", subtitle = "Fill one task per row. The Excel template has an Instructions sheet explaining each column.")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton("Template (.xlsx)", { vm.downloadTemplate(true) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, loading = state.preparing)
                        TayButton("Template (.csv)", { vm.downloadTemplate(false) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, enabled = !state.preparing)
                    }
                    Text("Columns: ${BulkField.entries.joinToString(", ") { it.label }}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader("2. Choose your file", subtitle = ".csv or .xlsx, up to ${Format.bytes(BulkImport.MAX_BYTES)} and ${BulkImport.MAX_ROWS} rows. Read on this device.")
                    val sheet = state.sheet
                    if (sheet == null) {
                        if (state.parsing) InlineLoader()
                        else TayButton("Choose file", onChoose, leadingIcon = Lucide.Upload, modifier = Modifier.fillMaxWidth())
                    } else {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            androidx.compose.material3.Icon(Lucide.FileSpreadsheet, null, tint = c.success)
                            Column(Modifier.weight(1f)) {
                                Text(sheet.fileName, style = MaterialTheme.typography.titleSmall, color = c.fg)
                                Text("${Format.bytes(sheet.sizeBytes.coerceAtLeast(0))} · ${plural(sheet.rows.size, "row")} · ${state.mappedCount} of ${BulkField.entries.size} columns mapped", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                            }
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            TayButton(if (state.showMapping) "Hide column mapping" else "Edit column mapping", vm::toggleMapping, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                            TayButton("Start over", vm::reset, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.RotateCcw)
                        }
                        if (!state.titleMapped) InfoBanner("We couldn't find a Title column. Map it below.", tone = Tone.Danger)
                        if (state.showMapping) {
                            val headerOptions = listOf(Option(-1, "— Not mapped —")) + sheet.headers.mapIndexed { i, h -> Option(i, h.ifBlank { "Column ${i + 1}" }) }
                            BulkField.entries.forEach { f ->
                                TayDropdown(headerOptions, state.mapping[f] ?: -1, { vm.setMapping(f, it) }, label = f.label, required = f.required)
                            }
                        }
                    }
                    state.fileError?.let { InfoBanner(it, tone = Tone.Danger) }
                }
            }
        }
        if (state.sheet != null) {
            item {
                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        CardHeader("3. Preview & validate", subtitle = "Showing ${minOf(BulkImport.PREVIEW_ROWS, filteredTotal)} of ${plural(filteredTotal, "row")}")
                        TayButton(
                            if (state.validation != null) "Re-validate" else "Validate", vm::validate, leadingIcon = Lucide.Check,
                            loading = state.validating, enabled = state.drafts.isNotEmpty() && state.imported == null, modifier = Modifier.fillMaxWidth(),
                        )
                        if (state.validation != null) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                TayBadge("${state.okCount} valid", tone = Tone.Success)
                                TayBadge("${state.failedCount} with errors", tone = if (state.failedCount > 0) Tone.Danger else Tone.Neutral)
                            }
                            TayCheckboxRow(state.errorsOnly, vm::setErrorsOnly, "Show errors only")
                            if (state.failedCount > 0) TayButton("Download error report", vm::downloadErrors, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Download, enabled = !state.preparing)
                        }
                    }
                }
            }
            if (visible.isEmpty()) item { Text(if (state.errorsOnly) "No rows with errors." else "No rows.", style = MaterialTheme.typography.bodyMedium, color = c.muted) }
            items(visible, key = { it.rowNumber }) { d -> DraftCard(d, state.validation?.get(d.rowNumber)) }
        }
        if (state.validation != null) {
            item {
                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        val imported = state.imported
                        CardHeader("4. Import", subtitle = if (imported != null) "Import finished" else "Only valid rows are imported. Fix errors in your file and upload again to import the rest.")
                        if (imported == null) {
                            TayButton("Import ${plural(state.okCount, "valid row")}", vm::import, leadingIcon = Lucide.Upload, loading = state.importing, enabled = state.okCount > 0, modifier = Modifier.fillMaxWidth())
                        } else {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                TayBadge("${imported.created} created", tone = Tone.Success)
                                if (imported.failed + state.failedCount > 0) TayBadge("${imported.failed + state.failedCount} not imported", tone = Tone.Danger)
                            }
                            val numbers = imported.results.filter { it.ok && it.number != null }
                            if (numbers.isNotEmpty()) {
                                Text("Created task numbers", style = MaterialTheme.typography.labelLarge, color = c.fg)
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { numbers.forEach { TayBadge(it.number!!, tone = Tone.Brand) } }
                            }
                            TayButton("View tasks", onViewTasks, modifier = Modifier.fillMaxWidth())
                            if (imported.failed + state.failedCount > 0) TayButton("Download error report", vm::downloadErrors, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, enabled = !state.preparing, modifier = Modifier.fillMaxWidth())
                            TayButton("Upload another file", vm::reset, variant = ButtonVariant.Ghost, leadingIcon = Lucide.RotateCcw, modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            }
        }
        item { androidx.compose.foundation.layout.Spacer(Modifier.navigationBarsPadding()) }
    }
}

@Composable
private fun DraftCard(d: BulkDraft, result: co.tay.app.data.remote.dto.BulkRowResult?) {
    val c = TayTheme.colors
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Row ${d.rowNumber}", style = MaterialTheme.typography.labelMedium, color = c.subtle, modifier = Modifier.weight(1f))
                when {
                    result == null -> Text("Not checked", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    result.ok -> TayBadge("OK", tone = Tone.Success)
                    else -> TayBadge("Error", tone = Tone.Danger)
                }
            }
            Text(d[BulkField.Title].ifEmpty { "(missing title)" }, style = MaterialTheme.typography.titleSmall, color = if (d[BulkField.Title].isEmpty()) c.danger else c.fg)
            listOf(BulkField.Category, BulkField.Priority, BulkField.DueDate, BulkField.AssigneeEmails, BulkField.Tags).forEach { f ->
                if (d[f].isNotEmpty()) Text("${f.label}: ${d[f]}", style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
            if (result != null && !result.ok) {
                TayDivider(Modifier.padding(vertical = 4.dp))
                result.errors.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = c.danger) }
            }
        }
    }
}
