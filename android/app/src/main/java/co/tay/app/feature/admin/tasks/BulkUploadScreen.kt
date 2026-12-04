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
import co.tay.app.core.i18n.tr

@Composable
fun BulkUploadScreen(onBack: () -> Unit, onViewTasks: () -> Unit, vm: BulkUploadViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    var exported by remember { mutableStateOf<ExportedFile?>(null) }
    LaunchedEffect(vm) { vm.effects.collect { if (it is BulkUploadEffect.Exported) exported = it.file } }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { vm.pickFile(it) }

    ScreenScaffold(title = tr("Bulk upload"), onBack = onBack) { padding ->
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

private val STEP_NAMES get() = listOf(tr("Template"), tr("Upload"), tr("Validate"), tr("Import"))

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun BulkUploadContent(state: BulkUploadState, modifier: Modifier, onChoose: () -> Unit, vm: BulkUploadViewModel, onViewTasks: () -> Unit) {
    val c = TayTheme.colors
    val (visible, filteredTotal) = state.visibleDrafts()
    LazyColumn(modifier, contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            val step = state.step.coerceAtMost(4)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(tr("Step {step} of 4 · {value}", "step" to step, "value" to STEP_NAMES[step - 1]), style = MaterialTheme.typography.labelLarge, color = c.fg)
                LinearProgressIndicator(progress = { (if (state.step > 4) 4 else state.step) / 4f }, Modifier.fillMaxWidth(), color = c.brand, trackColor = c.surface3)
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader(tr("1. Get the template"), subtitle = tr("Fill one task per row. The Excel template has an Instructions sheet explaining each column."))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(tr("Template (.xlsx)"), { vm.downloadTemplate(true) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, loading = state.preparing)
                        TayButton(tr("Template (.csv)"), { vm.downloadTemplate(false) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, enabled = !state.preparing)
                    }
                    Text(tr("Columns: {names}", "names" to BulkField.entries.joinToString(", ") { it.label }), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader(tr("2. Choose your file"), subtitle = tr(".csv or .xlsx, up to {size} and {rows} rows. Read on this device.", "size" to Format.bytes(BulkImport.MAX_BYTES), "rows" to BulkImport.MAX_ROWS))
                    val sheet = state.sheet
                    if (sheet == null) {
                        if (state.parsing) InlineLoader()
                        else TayButton(tr("Choose file"), onChoose, leadingIcon = Lucide.Upload, modifier = Modifier.fillMaxWidth())
                    } else {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            androidx.compose.material3.Icon(Lucide.FileSpreadsheet, null, tint = c.success)
                            Column(Modifier.weight(1f)) {
                                Text(sheet.fileName, style = MaterialTheme.typography.titleSmall, color = c.fg)
                                Text(tr("{size} · {rows, plural, one {# row} other {# rows}} · {mapped} of {total} columns mapped", "size" to Format.bytes(sheet.sizeBytes.coerceAtLeast(0)), "rows" to sheet.rows.size, "mapped" to state.mappedCount, "total" to BulkField.entries.size), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                            }
                        }
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            TayButton(if (state.showMapping) tr("Hide column mapping") else tr("Edit column mapping"), vm::toggleMapping, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                            TayButton(tr("Start over"), vm::reset, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.RotateCcw)
                        }
                        if (!state.titleMapped) InfoBanner(tr("We couldn't find a Title column. Map it below."), tone = Tone.Danger)
                        if (state.showMapping) {
                            val headerOptions = listOf(Option(-1, tr("— Not mapped —"))) + sheet.headers.mapIndexed { i, h -> Option(i, h.ifBlank { tr("Column {value}", "value" to i + 1) }) }
                            BulkField.entries.forEach { f ->
                                TayDropdown(headerOptions, state.mapping[f] ?: -1, { vm.setMapping(f, it) }, label = f.title, required = f.required)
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
                        CardHeader(tr("3. Preview & validate"), subtitle = tr("Showing {shown} of {total, plural, one {# row} other {# rows}}", "shown" to minOf(BulkImport.PREVIEW_ROWS, filteredTotal), "total" to filteredTotal))
                        TayButton(
                            if (state.validation != null) tr("Re-validate") else tr("Validate"), vm::validate, leadingIcon = Lucide.Check,
                            loading = state.validating, enabled = state.drafts.isNotEmpty() && state.imported == null, modifier = Modifier.fillMaxWidth(),
                        )
                        if (state.validation != null) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                TayBadge(tr("{count} valid", "count" to state.okCount), tone = Tone.Success)
                                TayBadge(tr("{failedCount} with errors", "failedCount" to state.failedCount), tone = if (state.failedCount > 0) Tone.Danger else Tone.Neutral)
                            }
                            TayCheckboxRow(state.errorsOnly, vm::setErrorsOnly, tr("Show errors only"))
                            if (state.failedCount > 0) TayButton(tr("Download error report"), vm::downloadErrors, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Download, enabled = !state.preparing)
                        }
                    }
                }
            }
            if (visible.isEmpty()) item { Text(if (state.errorsOnly) tr("No rows with errors.") else tr("No rows."), style = MaterialTheme.typography.bodyMedium, color = c.muted) }
            items(visible, key = { it.rowNumber }) { d -> DraftCard(d, state.validation?.get(d.rowNumber)) }
        }
        if (state.validation != null) {
            item {
                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        val imported = state.imported
                        CardHeader(tr("4. Import"), subtitle = if (imported != null) tr("Import finished") else tr("Only valid rows are imported. Fix errors in your file and upload again to import the rest."))
                        if (imported == null) {
                            TayButton(tr("{count, plural, one {Import # valid row} other {Import # valid rows}}", "count" to state.okCount), vm::import, leadingIcon = Lucide.Upload, loading = state.importing, enabled = state.okCount > 0, modifier = Modifier.fillMaxWidth())
                        } else {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                TayBadge(tr("{count} created", "count" to imported.created), tone = Tone.Success)
                                if (imported.failed + state.failedCount > 0) TayBadge(tr("{failedCount} not imported", "failedCount" to imported.failed + state.failedCount), tone = Tone.Danger)
                            }
                            val numbers = imported.results.filter { it.ok && it.number != null }
                            if (numbers.isNotEmpty()) {
                                Text(tr("Created task numbers"), style = MaterialTheme.typography.labelLarge, color = c.fg)
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { numbers.forEach { TayBadge(it.number!!, tone = Tone.Brand) } }
                            }
                            TayButton(tr("View tasks"), onViewTasks, modifier = Modifier.fillMaxWidth())
                            if (imported.failed + state.failedCount > 0) TayButton(tr("Download error report"), vm::downloadErrors, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Download, enabled = !state.preparing, modifier = Modifier.fillMaxWidth())
                            TayButton(tr("Upload another file"), vm::reset, variant = ButtonVariant.Ghost, leadingIcon = Lucide.RotateCcw, modifier = Modifier.fillMaxWidth())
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
                Text(tr("Row {rowNumber}", "rowNumber" to d.rowNumber), style = MaterialTheme.typography.labelMedium, color = c.subtle, modifier = Modifier.weight(1f))
                when {
                    result == null -> Text(tr("Not checked"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    result.ok -> TayBadge(tr("OK"), tone = Tone.Success)
                    else -> TayBadge(tr("Error"), tone = Tone.Danger)
                }
            }
            Text(d[BulkField.Title].ifEmpty { tr("(missing title)") }, style = MaterialTheme.typography.titleSmall, color = if (d[BulkField.Title].isEmpty()) c.danger else c.fg)
            listOf(BulkField.Category, BulkField.Priority, BulkField.DueDate, BulkField.AssigneeEmails, BulkField.Tags).forEach { f ->
                if (d[f].isNotEmpty()) Text(tr("{label}: {value}", "label" to f.title, "value" to d[f]), style = MaterialTheme.typography.bodySmall, color = c.muted)
            }
            if (result != null && !result.ok) {
                TayDivider(Modifier.padding(vertical = 4.dp))
                result.errors.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = c.danger) }
            }
        }
    }
}
