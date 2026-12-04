package co.tay.app.core.export

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.utilities.Format
import com.composables.icons.lucide.Download
import com.composables.icons.lucide.ExternalLink
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Share
import co.tay.app.core.i18n.tr

/**
 * "Your file is ready": preview/open in another app, share, or save to a location chosen with the Storage Access Framework.
 * Intents are supplied by the caller (FileRepository builds them against the FileProvider); no storage permission is needed.
 */
@Composable
fun ExportFileSheet(
    file: ExportedFile,
    openIntent: () -> Intent,
    shareIntent: () -> Intent,
    onSaveTo: (Uri) -> Unit,
    onError: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument(file.mimeType)) { uri ->
        if (uri != null) { onSaveTo(uri); onDismiss() }
    }
    fun launch(intent: Intent, failure: String) {
        try { context.startActivity(intent); onDismiss() } catch (_: ActivityNotFoundException) { onError(failure) }
    }
    val size = runCatching { Format.bytes(file.file.length()) }.getOrDefault("")
    TayBottomSheet(onDismiss = onDismiss, title = tr("File ready")) {
        Text(if (size.isNotEmpty()) tr("{name} · {size}", "name" to file.displayName, "size" to size) else file.displayName, Modifier.padding(horizontal = 16.dp, vertical = 4.dp), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
        ActionRow(Lucide.ExternalLink, if (file.mimeType == ExportedFile.MIME_PDF) tr("Preview / open") else tr("Open")) { launch(openIntent(), tr("No app on this device can open this file. Try Share or Save instead.")) }
        ActionRow(Lucide.Share, tr("Share")) { launch(shareIntent(), tr("Nothing to share this file with.")) }
        ActionRow(Lucide.Download, tr("Save to device")) { save.launch(file.displayName) }
    }
}

@Composable
private fun ActionRow(icon: androidx.compose.ui.graphics.vector.ImageVector, label: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Icon(icon, null, Modifier.size(22.dp), tint = TayTheme.colors.muted)
        Text(label, style = MaterialTheme.typography.bodyLarge, color = TayTheme.colors.fg)
    }
}
