package co.tay.app.core.files

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.FileProvider
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.IoDispatcher
import co.tay.app.core.network.ApiErrors
import co.tay.app.core.network.safeApiCall
import co.tay.app.data.remote.api.UploadApi
import co.tay.app.data.remote.dto.UploadResponse
import co.tay.app.domain.model.Attachment
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import java.io.File
import java.io.IOException
import java.util.UUID
import javax.inject.Inject
import javax.inject.Named
import javax.inject.Singleton
import co.tay.app.core.i18n.tr

typealias ProgressListener = (done: Long, total: Long) -> Unit

data class PickedFile(val uri: Uri, val name: String, val size: Long, val mimeType: String)

/**
 * File transfer against the existing backend contract (no AWS credentials in the app):
 *  - upload: `POST /uploads` multipart field `file`, streamed from the content URI (never fully loaded in memory);
 *  - download: the attachment's short-lived signed URL (HMAC local driver or presigned S3), fetched *without* our bearer token;
 *  - share/open via FileProvider (`cache/shared`), so no broad storage permission is needed (pickers use the Storage Access Framework).
 */
@Singleton
class FileRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val api: UploadApi,
    @Named("download") private val downloadClient: OkHttpClient,
    @IoDispatcher private val io: CoroutineDispatcher,
) {
    /** Server limit is MAX_UPLOAD_MB (default 20). The server stays the authority; this only fails fast. */
    val maxUploadBytes: Long = 20L * 1024 * 1024

    fun describe(uri: Uri): PickedFile {
        var name = "file"
        var size = -1L
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                c.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let { name = c.getString(it) ?: name }
                c.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !c.isNull(it) }?.let { size = c.getLong(it) }
            }
        }
        return PickedFile(uri, name, size, context.contentResolver.getType(uri) ?: "application/octet-stream")
    }

    suspend fun upload(uri: Uri, onProgress: ProgressListener = { _, _ -> }): AppResult<UploadResponse> = withContext(io) {
        val file = describe(uri)
        if (file.size > maxUploadBytes) {
            return@withContext AppResult.Failure(ApiError(ErrorKind.Validation, tr("Files must be {value} MB or smaller", "value" to maxUploadBytes / (1024 * 1024)), fields = mapOf("file" to tr("Too large"))))
        }
        val body = object : RequestBody() {
            override fun contentType() = file.mimeType.toMediaTypeOrNull()
            override fun contentLength() = file.size // -1 = unknown → chunked
            override fun writeTo(sink: BufferedSink) {
                val input = context.contentResolver.openInputStream(uri) ?: throw IOException("Can't open the selected file")
                input.source().use { src ->
                    var sent = 0L
                    val buf = okio.Buffer()
                    while (true) {
                        val n = src.read(buf, 8192)
                        if (n == -1L) break
                        sink.write(buf, n)
                        sent += n
                        onProgress(sent, file.size)
                    }
                }
            }
        }
        safeApiCall { api.upload(MultipartBody.Part.createFormData("file", file.name, body)) }
    }

    /** Downloads to the app cache and returns the file. A 403 means the signed URL expired: refetch the task and retry. */
    suspend fun download(attachment: Attachment, onProgress: ProgressListener = { _, _ -> }): AppResult<File> = withContext(io) {
        try {
            val dir = File(context.cacheDir, "shared").apply { mkdirs() }
            val target = File(dir, "${attachment.id.take(8)}_${sanitize(attachment.name)}")
            val request = Request.Builder().url(attachment.url).build()
            downloadClient.newCall(request).execute().use { response ->
                if (response.code == 403) return@withContext AppResult.Failure(ApiError(ErrorKind.Forbidden, tr("This download link has expired. Refresh and try again."), 403))
                if (!response.isSuccessful) return@withContext AppResult.Failure(ApiErrors.fromResponse(response.code, runCatching { response.body.string() }.getOrNull()))
                val total = response.body.contentLength().takeIf { it > 0 } ?: attachment.size
                response.body.byteStream().use { input ->
                    target.outputStream().use { out ->
                        val buffer = ByteArray(16 * 1024)
                        var done = 0L
                        while (true) {
                            currentCoroutineContext().ensureActive()
                            val n = input.read(buffer)
                            if (n == -1) break
                            out.write(buffer, 0, n)
                            done += n
                            onProgress(done, total)
                        }
                    }
                }
            }
            AppResult.Success(target)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Throwable) {
            AppResult.Failure(ApiErrors.fromThrowable(e))
        }
    }

    /** New empty file + content URI for the camera (`ActivityResultContracts.TakePicture`). */
    fun newCameraTarget(): Uri {
        val dir = File(context.cacheDir, "camera").apply { mkdirs() }
        return uriFor(File(dir, "photo_${UUID.randomUUID()}.jpg").apply { createNewFile() })
    }

    fun uriFor(file: File): Uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)

    fun openIntent(file: File, mimeType: String): Intent =
        Intent.createChooser(
            Intent(Intent.ACTION_VIEW).setDataAndType(uriFor(file), mimeType).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
            file.name,
        )

    fun shareIntent(file: File, mimeType: String, subject: String? = null): Intent {
        val uri = uriFor(file)
        return Intent.createChooser(
            Intent(Intent.ACTION_SEND).setType(mimeType).putExtra(Intent.EXTRA_STREAM, uri).apply { subject?.let { putExtra(Intent.EXTRA_SUBJECT, it) } }
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION).also { it.clipData = ClipData.newRawUri(file.name, uri) },
            subject ?: file.name,
        )
    }

    /** Writes a generated file (PDF/XLSX/CSV) into the cache so it can be previewed, shared or saved. */
    suspend fun saveToCache(fileName: String, writer: (java.io.OutputStream) -> Unit): File = withContext(io) {
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        File(dir, sanitize(fileName)).also { f -> f.outputStream().use(writer) }
    }

    /** Copies a cached file to a location the user picked with the Storage Access Framework (`CreateDocument`). */
    suspend fun copyTo(file: File, destination: Uri): AppResult<Unit> = withContext(io) {
        try {
            context.contentResolver.openOutputStream(destination)?.use { out -> file.inputStream().use { it.copyTo(out) } } ?: throw IOException("Can't write to the chosen location")
            AppResult.Success(Unit)
        } catch (e: Throwable) {
            AppResult.Failure(ApiErrors.fromThrowable(e))
        }
    }

    /** Frees cached downloads/exports. Safe to call any time (called on sign-out). */
    fun clearCache() {
        File(context.cacheDir, "shared").deleteRecursively()
        File(context.cacheDir, "camera").deleteRecursively()
    }

    private fun sanitize(name: String) = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(120).ifBlank { "file" }
}
