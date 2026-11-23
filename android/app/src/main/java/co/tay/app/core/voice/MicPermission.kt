package co.tay.app.core.voice

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import co.tay.app.core.designsystem.components.ConfirmDialog

/** What to do when the user taps the mic. Pure so the permission flow can be tested. */
enum class MicStep { Granted, ExplainThenAsk, OpenSettings }

object MicPermissionLogic {
    /**
     * [blockedBefore]: a previous request was denied and Android will no longer show the system dialog
     * (`shouldShowRequestPermissionRationale` is false after a denial), so only the app settings can grant it.
     */
    fun next(granted: Boolean, blockedBefore: Boolean): MicStep = when {
        granted -> MicStep.Granted
        blockedBefore -> MicStep.OpenSettings
        else -> MicStep.ExplainThenAsk
    }
}

/**
 * RECORD_AUDIO is requested only when the user taps a mic, behind a rationale dialog. Use [rememberMicPermission],
 * call [ensure] from the click handler, and place [MicPermissionDialogs] once in the screen.
 */
@Stable
class MicPermissionState internal constructor(private val context: Context, private val launch: () -> Unit) {
    internal var showRationale by mutableStateOf(false)
    internal var showSettings by mutableStateOf(false)
    internal var blockedBefore by mutableStateOf(false)
    private var pending: (() -> Unit)? = null

    val isGranted: Boolean
        get() = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    /** Runs [onGranted] now if the permission is held, otherwise walks the user through granting it. */
    fun ensure(onGranted: () -> Unit) {
        when (MicPermissionLogic.next(isGranted, blockedBefore)) {
            MicStep.Granted -> onGranted()
            MicStep.ExplainThenAsk -> { pending = onGranted; showRationale = true }
            MicStep.OpenSettings -> { pending = onGranted; showSettings = true }
        }
    }

    internal fun requestNow() { showRationale = false; launch() }

    internal fun onResult(granted: Boolean) {
        val activity = context.findActivity()
        if (granted) { blockedBefore = false; pending?.invoke() }
        else {
            // After a denial the system dialog no longer appears once rationale is false: send the user to Settings.
            blockedBefore = activity != null && !ActivityCompat.shouldShowRequestPermissionRationale(activity, Manifest.permission.RECORD_AUDIO)
            showSettings = blockedBefore
        }
        pending = null
    }

    internal fun dismiss() { showRationale = false; showSettings = false; pending = null }

    internal fun openSettings() {
        showSettings = false
        context.startActivity(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
    }
}

@Composable
fun rememberMicPermission(): MicPermissionState {
    val context = LocalContext.current
    var holder: MicPermissionState? = null
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> holder?.onResult(granted) }
    var blocked by rememberSaveable { mutableStateOf(false) }
    val state = remember(context) { MicPermissionState(context) { launcher.launch(Manifest.permission.RECORD_AUDIO) } }
    holder = state
    // Keep the "blocked" flag across rotation / process recreation.
    if (blocked && !state.blockedBefore) state.blockedBefore = true
    blocked = state.blockedBefore
    return state
}

@Composable
fun MicPermissionDialogs(state: MicPermissionState) {
    if (state.showRationale) {
        ConfirmDialog(
            title = "Allow microphone access?",
            message = "tay uses the microphone only while you are recording, to turn what you say into text. " +
                "If you allow voice transcription, the recording is sent to be transcribed when you stop; otherwise your device's own " +
                "speech recognition is used. The app does not store recordings, and the text is sent to the assistant to find your tasks.",
            confirmLabel = "Continue",
            dismissLabel = "Not now",
            onConfirm = state::requestNow,
            onDismiss = state::dismiss,
        )
    }
    if (state.showSettings) {
        ConfirmDialog(
            title = "Microphone is turned off",
            message = "Microphone access was denied. To dictate, allow it for tay in the app settings. You can also type your tasks instead.",
            confirmLabel = "Open settings",
            dismissLabel = "Not now",
            onConfirm = state::openSettings,
            onDismiss = state::dismiss,
        )
    }
}

internal tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
