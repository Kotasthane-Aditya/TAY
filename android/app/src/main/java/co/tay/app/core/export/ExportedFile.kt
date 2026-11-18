package co.tay.app.core.export

import java.io.File

/** A generated PDF/XLSX/CSV sitting in the app cache, ready to be opened, shared or saved to the device. */
data class ExportedFile(val file: File, val displayName: String, val mimeType: String) {
    companion object {
        const val MIME_PDF = "application/pdf"
        const val MIME_CSV = "text/csv"
        const val MIME_XLSX = XlsxWriter.MIME
    }
}
