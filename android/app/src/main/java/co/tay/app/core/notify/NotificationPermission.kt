package co.tay.app.core.notify

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import java.util.concurrent.atomic.AtomicBoolean

private val askedThisSession = AtomicBoolean(false)

/**
 * Returns a function that asks for POST_NOTIFICATIONS (Android 13+) once per app session, and only when the permission is
 * missing. Call it at the moments the user shows interest: first setting a reminder, or opening Notifications. The system
 * itself stops showing the dialog after repeated denials, so this never nags.
 */
@Composable
fun rememberNotificationPermissionRequester(onResult: (granted: Boolean) -> Unit = {}): () -> Unit {
    val context = LocalContext.current
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission(), onResult)
    return remember(context, launcher) {
        {
            val needed = Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            if (needed && askedThisSession.compareAndSet(false, true)) launcher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }
}
