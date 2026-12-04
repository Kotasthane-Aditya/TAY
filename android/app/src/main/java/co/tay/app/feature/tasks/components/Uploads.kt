package co.tay.app.feature.tasks.components

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.common.Ids
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.files.FileRepository
import co.tay.app.core.utilities.Format
import com.composables.icons.lucide.File
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.X
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import co.tay.app.core.i18n.tr

enum class UploadStatus { Uploading, Done, Failed }

data class UploadItem(
    val key: String,
    val name: String,
    val size: Long,
    val progress: Float,
    val status: UploadStatus,
    val serverId: String? = null,
    val error: String? = null,
)

/**
 * Uploads picked files through [FileRepository] and exposes their progress. One queue per place that uploads (form, complete
 * dialog, attachments panel); a file is `Done` once the server answered with its id and can then be linked to a task.
 */
class UploadQueue(private val files: FileRepository, private val scope: CoroutineScope) {
    private val _items = MutableStateFlow<List<UploadItem>>(emptyList())
    val items: StateFlow<List<UploadItem>> = _items.asStateFlow()
    val busy: Boolean get() = _items.value.any { it.status == UploadStatus.Uploading }

    /** Fire-and-forget upload of [uris]. */
    fun add(uris: List<Uri>) { scope.launch { upload(uris) } }

    /** Uploads [uris] in parallel and returns the server ids of the files that succeeded. */
    suspend fun upload(uris: List<Uri>): List<String> = coroutineScope {
        uris.map { async { uploadOne(it) } }.awaitAll().filterNotNull()
    }

    private suspend fun uploadOne(uri: Uri): String? {
        val key = Ids.uid("up")
        val info = withContext(Dispatchers.IO) { files.describe(uri) }
        _items.update { it + UploadItem(key, info.name, info.size, 0f, UploadStatus.Uploading) }
        var lastPct = -1
        val result = files.upload(uri) { done, total ->
            val pct = if (total > 0) (done * 100 / total).toInt() else 0
            if (pct != lastPct) { lastPct = pct; patchItem(key) { it.copy(progress = pct / 100f) } }
        }
        return when (result) {
            is co.tay.app.core.common.AppResult.Success -> {
                patchItem(key) { it.copy(status = UploadStatus.Done, progress = 1f, serverId = result.value.id, size = result.value.size.takeIf { s -> s > 0 } ?: it.size) }
                result.value.id
            }
            is co.tay.app.core.common.AppResult.Failure -> {
                patchItem(key) { it.copy(status = UploadStatus.Failed, error = result.error.message) }
                null
            }
        }
    }

    private fun patchItem(key: String, f: (UploadItem) -> UploadItem) = _items.update { l -> l.map { if (it.key == key) f(it) else it } }

    fun remove(key: String) = _items.update { l -> l.filterNot { it.key == key } }
    fun removeFinished() = _items.update { l -> l.filter { it.status == UploadStatus.Uploading } }
    fun clear() { _items.value = emptyList() }
    fun doneIds(): List<String> = _items.value.mapNotNull { if (it.status == UploadStatus.Done) it.serverId else null }
}

/** Launchers for the two ways to add a file: the system document picker and the camera. */
class AttachmentPickers(val pickFiles: () -> Unit, val takePhoto: () -> Unit)

private val ACCEPTED_TYPES = arrayOf(
    "image/*", "application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/plain", "text/csv",
)

@Composable
fun rememberAttachmentPickers(newCameraTarget: () -> Uri, onPicked: (List<Uri>) -> Unit): AttachmentPickers {
    val pendingCamera = rememberSaveable { mutableStateOf<Uri?>(null) }
    val openDocs = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris -> if (uris.isNotEmpty()) onPicked(uris) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        val u = pendingCamera.value
        pendingCamera.value = null
        if (ok && u != null) onPicked(listOf(u))
    }
    return remember(openDocs, camera) {
        AttachmentPickers(
            pickFiles = { openDocs.launch(ACCEPTED_TYPES) },
            takePhoto = { val u = newCameraTarget(); pendingCamera.value = u; camera.launch(u) },
        )
    }
}

/** Rows for in-flight / failed uploads (name, size, progress bar, error, remove). */
@Composable
fun UploadRows(items: List<UploadItem>, onRemove: (String) -> Unit, modifier: Modifier = Modifier, showDone: Boolean = false) {
    val c = TayTheme.colors
    val shown = items.filter { showDone || it.status != UploadStatus.Done }
    if (shown.isEmpty()) return
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        shown.forEach { u ->
            Column(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().heightIn(min = 40.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(if (u.status == UploadStatus.Failed) Lucide.TriangleAlert else Lucide.File, null, Modifier.size(18.dp), tint = if (u.status == UploadStatus.Failed) c.danger else c.subtle)
                    Column(Modifier.weight(1f)) {
                        Text(u.name, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(
                            when (u.status) {
                                UploadStatus.Uploading -> tr("Uploading… {value}%", "value" to (u.progress * 100).toInt())
                                UploadStatus.Done -> Format.bytes(u.size)
                                UploadStatus.Failed -> u.error ?: tr("Upload failed")
                            },
                            style = MaterialTheme.typography.bodySmall, color = if (u.status == UploadStatus.Failed) c.danger else c.subtle,
                        )
                    }
                    if (u.status != UploadStatus.Uploading) TayIconButton(Lucide.X, tr("Remove {name}", "name" to u.name), { onRemove(u.key) })
                }
                if (u.status == UploadStatus.Uploading) {
                    LinearProgressIndicator(progress = { u.progress }, modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp), color = c.brand, trackColor = c.surface3)
                }
            }
        }
    }
}
