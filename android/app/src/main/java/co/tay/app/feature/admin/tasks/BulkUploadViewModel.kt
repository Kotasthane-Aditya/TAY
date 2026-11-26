package co.tay.app.feature.admin.tasks

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.IoDispatcher
import co.tay.app.core.export.CsvWriter
import co.tay.app.core.export.ExportedFile
import co.tay.app.core.export.XlsxWriter
import co.tay.app.core.files.FileRepository
import co.tay.app.data.remote.dto.BulkCreateResponse
import co.tay.app.data.remote.dto.BulkRowResult
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.TaskRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.InputStream
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import co.tay.app.core.i18n.tr

/** Opens picked documents. A seam so the view model can be tested without a ContentResolver. */
interface DocumentSource {
    fun describe(uri: Uri): Pair<String, Long>
    fun open(uri: Uri): InputStream
}

class ContentResolverDocumentSource @Inject constructor(@ApplicationContext private val context: Context, private val files: FileRepository) : DocumentSource {
    override fun describe(uri: Uri): Pair<String, Long> = files.describe(uri).let { it.name to it.size }
    override fun open(uri: Uri): InputStream = context.contentResolver.openInputStream(uri) ?: throw java.io.IOException("Can't open the selected file")
}

data class BulkUploadState(
    val parsing: Boolean = false,
    val fileError: String? = null,
    val sheet: ParsedSheet? = null,
    val mapping: Map<BulkField, Int> = emptyMap(),
    val showMapping: Boolean = false,
    val drafts: List<BulkDraft> = emptyList(),
    val validation: Map<Int, BulkRowResult>? = null,
    val validating: Boolean = false,
    val errorsOnly: Boolean = false,
    val importing: Boolean = false,
    val imported: BulkCreateResponse? = null,
    val templateDone: Boolean = false,
    val preparing: Boolean = false,
) {
    val okCount: Int get() = validation?.let { v -> drafts.count { v[it.rowNumber]?.ok == true } } ?: 0
    val failedCount: Int get() = validation?.let { drafts.size - okCount } ?: 0
    val titleMapped: Boolean get() = (mapping[BulkField.Title] ?: -1) >= 0
    val mappedCount: Int get() = mapping.values.count { it >= 0 }

    /** 1 template, 2 upload, 3 validate, 4 import, 5 done (web stepper). */
    val step: Int get() = when {
        imported != null -> 5
        validation != null -> 4
        sheet != null -> 3
        templateDone -> 2
        else -> 1
    }

    /** Rows to show in the preview list (first [BulkImport.PREVIEW_ROWS]) and how many match the filter. */
    fun visibleDrafts(): Pair<List<BulkDraft>, Int> {
        val list = if (errorsOnly && validation != null) drafts.filter { validation[it.rowNumber]?.ok != true } else drafts
        return list.take(BulkImport.PREVIEW_ROWS) to list.size
    }

    /** Server messages for rows that failed validation or import. */
    fun failures(): Map<Int, List<String>> {
        val out = LinkedHashMap<Int, List<String>>()
        validation?.values?.filter { !it.ok }?.forEach { out[it.rowNumber] = it.errors }
        imported?.results?.filter { !it.ok }?.forEach { out[it.rowNumber] = it.errors }
        return out
    }
}

sealed interface BulkUploadEffect { data class Exported(val file: ExportedFile) : BulkUploadEffect }

@HiltViewModel
class BulkUploadViewModel @Inject constructor(
    private val tasks: TaskRepository,
    private val lookup: LookupRepository,
    private val files: FileRepository,
    private val documents: DocumentSource,
    private val messenger: AppMessenger,
    @IoDispatcher private val io: CoroutineDispatcher,
) : ViewModel() {
    private val _state = MutableStateFlow(BulkUploadState())
    val state: StateFlow<BulkUploadState> = _state.asStateFlow()
    private val _effects = Channel<BulkUploadEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    init { viewModelScope.launch { lookup.load() } }

    fun pickFile(uri: Uri?) {
        if (uri == null) return
        reset()
        viewModelScope.launch {
            _state.update { it.copy(parsing = true) }
            val parsed = withContext(io) {
                runCatching {
                    val (name, size) = documents.describe(uri)
                    BulkImport.parse(name, size) { documents.open(uri) }
                }
            }
            parsed.onSuccess { sheet ->
                val mapping = BulkImport.autoMap(sheet.headers)
                _state.update {
                    it.copy(parsing = false, sheet = sheet, mapping = mapping, drafts = BulkImport.drafts(sheet, mapping),
                        showMapping = BulkImport.needsMapping(sheet.headers, mapping), templateDone = true)
                }
            }.onFailure { e ->
                _state.update { it.copy(parsing = false, fileError = (e as? BulkFileException)?.message ?: tr("Could not read this file.")) }
            }
        }
    }

    fun reset() = _state.update { it.copy(sheet = null, mapping = emptyMap(), drafts = emptyList(), validation = null, imported = null, fileError = null, errorsOnly = false, showMapping = false) }

    fun toggleMapping() = _state.update { it.copy(showMapping = !it.showMapping) }

    fun setMapping(field: BulkField, index: Int) = _state.update { s ->
        val sheet = s.sheet ?: return@update s
        val mapping = s.mapping + (field to index)
        s.copy(mapping = mapping, drafts = BulkImport.drafts(sheet, mapping), validation = null, imported = null)
    }

    fun setErrorsOnly(v: Boolean) = _state.update { it.copy(errorsOnly = v) }

    fun validate() {
        val s = _state.value
        if (!s.titleMapped) { messenger.warning(tr("Map the Title column first")); return }
        if (s.validating || s.drafts.isEmpty()) return
        viewModelScope.launch {
            _state.update { it.copy(validating = true) }
            when (val r = tasks.bulkCreate(s.drafts.map(BulkImport::toRequest), dryRun = true)) {
                is AppResult.Success -> {
                    val res = r.value
                    val ok = res.results.count { it.ok }
                    _state.update { it.copy(validating = false, validation = res.results.associateBy { x -> x.rowNumber }, errorsOnly = res.failed > 0) }
                    val text = tr("{ok} valid, {failed} with errors", "ok" to ok, "failed" to res.failed)
                    if (res.failed > 0) messenger.warning(text) else messenger.success(text)
                }
                is AppResult.Failure -> { _state.update { it.copy(validating = false) }; messenger.error(tr("Validation failed"), r.error.message) }
            }
        }
    }

    fun import() {
        val s = _state.value
        val v = s.validation ?: return
        if (s.importing) return
        val valid = s.drafts.filter { v[it.rowNumber]?.ok == true }
        if (valid.isEmpty()) return
        viewModelScope.launch {
            _state.update { it.copy(importing = true) }
            when (val r = tasks.bulkCreate(valid.map(BulkImport::toRequest), dryRun = false)) {
                is AppResult.Success -> {
                    _state.update { it.copy(importing = false, imported = r.value) }
                    lookup.load(force = true)
                    messenger.success(tr("{count, plural, one {Imported # task} other {Imported # tasks}}", "count" to r.value.created), if (r.value.failed > 0) tr("{failed} row(s) failed during import", "failed" to r.value.failed) else null)
                }
                is AppResult.Failure -> { _state.update { it.copy(importing = false) }; messenger.error(tr("Import failed"), r.error.message) }
            }
        }
    }

    // ---------- template and error report ----------

    fun downloadTemplate(xlsx: Boolean) {
        if (_state.value.preparing) return
        viewModelScope.launch {
            _state.update { it.copy(preparing = true) }
            runCatching {
                val cats = lookup.categories.value
                val today = LocalDate.now()
                if (xlsx) {
                    val name = "bulk-task-template.xlsx"
                    val file = files.saveToCache(name) { XlsxWriter.write(it, BulkImport.templateSheets(cats, today)) }
                    ExportedFile(file, name, ExportedFile.MIME_XLSX)
                } else {
                    val name = "bulk-task-template.csv"
                    val file = files.saveToCache(name) { CsvWriter.write(it, BulkImport.templateRows(cats, today), bom = true) }
                    ExportedFile(file, name, ExportedFile.MIME_CSV)
                }
            }.onSuccess { f ->
                _state.update { it.copy(templateDone = true) }
                _effects.send(BulkUploadEffect.Exported(f))
            }.onFailure { messenger.error(tr("Could not create template"), it.message) }
            _state.update { it.copy(preparing = false) }
        }
    }

    fun downloadErrors() {
        val s = _state.value
        val failures = s.failures()
        if (failures.isEmpty() || s.preparing) return
        viewModelScope.launch {
            _state.update { it.copy(preparing = true) }
            runCatching {
                val name = "bulk-upload-errors-${LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE)}.xlsx"
                val rows = BulkImport.errorReportRows(s.drafts, failures)
                val file = files.saveToCache(name) { out ->
                    XlsxWriter.write(out, listOf(co.tay.app.core.export.XlsxSheet(tr("Errors"), rows, columnWidths = listOf(12.0, 40.0, 80.0))))
                }
                ExportedFile(file, name, ExportedFile.MIME_XLSX)
            }.onSuccess { _effects.send(BulkUploadEffect.Exported(it)) }.onFailure { messenger.error(tr("Could not create the error report"), it.message) }
            _state.update { it.copy(preparing = false) }
        }
    }

    fun openIntent(f: ExportedFile) = files.openIntent(f.file, f.mimeType)
    fun shareIntent(f: ExportedFile) = files.shareIntent(f.file, f.mimeType, f.displayName)
    fun notifyError(message: String) = messenger.error(message)
    fun saveTo(f: ExportedFile, uri: Uri) {
        viewModelScope.launch {
            when (val r = files.copyTo(f.file, uri)) {
                is AppResult.Success -> messenger.success(tr("Saved to your device"))
                is AppResult.Failure -> messenger.error(r.error)
            }
        }
    }
}
