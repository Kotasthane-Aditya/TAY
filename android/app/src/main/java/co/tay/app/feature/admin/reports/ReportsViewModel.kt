package co.tay.app.feature.admin.reports

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.export.AndroidPdfTextMeasurer
import co.tay.app.core.export.CsvWriter
import co.tay.app.core.export.ExportedFile
import co.tay.app.core.export.PdfPageRenderer
import co.tay.app.core.export.XlsxWriter
import co.tay.app.core.files.FileRepository
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.ReportQuery
import co.tay.app.data.remote.dto.ReportResponse
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.repository.DashboardRepository
import co.tay.app.domain.repository.LookupRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalDateTime
import javax.inject.Inject
import co.tay.app.core.i18n.tr

enum class ExportKind(val ext: String) {
    Pdf("pdf"), Excel("xlsx"), Csv("csv");

    val label: String get() = when (this) { Pdf -> "PDF"; Excel -> tr("Excel"); Csv -> "CSV" }
}

data class ReportsState(
    val filters: ReportFilters = ReportFilters(),
    val rangeError: String? = null,
    val applied: ReportQuery? = null,
    val result: Loadable<ReportResponse> = Loadable.Loading,
    val running: Boolean = false,
    val rowsShown: Int = ReportsViewModel.ROWS_PAGE,
    val exporting: ExportKind? = null,
)

sealed interface ReportsEffect { data class Exported(val file: ExportedFile) : ReportsEffect }

@HiltViewModel
class ReportsViewModel @Inject constructor(
    private val dashboard: DashboardRepository,
    private val lookup: LookupRepository,
    private val files: FileRepository,
    private val session: SessionManager,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(ReportsState())
    val state: StateFlow<ReportsState> = _state.asStateFlow()
    private val _effects = Channel<ReportsEffect>(Channel.BUFFERED)
    val effects = _effects.receiveAsFlow()

    val categories: StateFlow<List<Category>> = lookup.categories
    val people: StateFlow<List<DirectoryEntry>> = lookup.people

    init {
        viewModelScope.launch { lookup.load() }
        execute(ReportRules.defaultQuery(LocalDate.now()))
    }

    fun edit(change: (ReportFilters) -> ReportFilters) = _state.update { it.copy(filters = change(it.filters), rangeError = null) }

    /** Web "Run report". */
    fun run() {
        val built = ReportRules.buildQuery(_state.value.filters, LocalDate.now())
        _state.update { it.copy(rangeError = built.rangeError) }
        built.query?.let { execute(it) }
    }

    fun retry() { (_state.value.applied ?: ReportRules.defaultQuery(LocalDate.now())).let { execute(it) } }

    private fun execute(q: ReportQuery) {
        viewModelScope.launch {
            _state.update { it.copy(applied = q, running = true, rowsShown = ROWS_PAGE, result = if (it.result is Loadable.Content) it.result else Loadable.Loading) }
            when (val r = dashboard.report(q)) {
                is AppResult.Success -> _state.update { it.copy(result = Loadable.Content(r.value), running = false) }
                is AppResult.Failure -> _state.update {
                    if (it.result is Loadable.Content) { messenger.error(r.error); it.copy(running = false) } else it.copy(result = Loadable.Failed(r.error), running = false)
                }
            }
        }
    }

    fun showMoreRows() = _state.update { it.copy(rowsShown = it.rowsShown + ROWS_PAGE) }

    fun filterSummary(q: ReportQuery) = ReportRules.filterSummary(q, { id -> lookup.category(id)?.name ?: id }, { id -> lookup.person(id)?.name ?: id })

    // ---------- export (needs report.export; the screen hides the buttons without it) ----------

    fun export(kind: ExportKind) {
        val s = _state.value
        val data = (s.result as? Loadable.Content)?.data ?: return
        val q = s.applied ?: return
        if (s.exporting != null) return
        if (session.currentUser?.can(co.tay.app.domain.model.Perm.REPORT_EXPORT) != true) { messenger.error(tr("You don't have permission to export reports")); return }
        viewModelScope.launch {
            _state.update { it.copy(exporting = kind) }
            runCatching {
                val org = session.organizationFlow.value
                val meta = ReportMeta(org?.name ?: tr("Organisation"), ReportExport.brandColor(org?.branding?.primaryColor), filterSummary(q), LocalDateTime.now())
                val name = ReportExport.fileName(kind.ext)
                val file = files.saveToCache(name) { out ->
                    when (kind) {
                        ExportKind.Pdf -> PdfPageRenderer.write(ReportExport.pdf(data, meta, AndroidPdfTextMeasurer()).build(), out)
                        ExportKind.Excel -> XlsxWriter.write(out, ReportExport.sheets(data, meta))
                        ExportKind.Csv -> CsvWriter.write(out, ReportExport.csv(data, meta), bom = true, neutralizeFormulas = true)
                    }
                }
                ExportedFile(file, name, when (kind) { ExportKind.Pdf -> ExportedFile.MIME_PDF; ExportKind.Excel -> ExportedFile.MIME_XLSX; ExportKind.Csv -> ExportedFile.MIME_CSV })
            }.onSuccess { _effects.send(ReportsEffect.Exported(it)) }
                .onFailure { messenger.error(tr("{label} export failed", "label" to kind.label), it.message) }
            _state.update { it.copy(exporting = null) }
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

    companion object { const val ROWS_PAGE = 20 }
}
