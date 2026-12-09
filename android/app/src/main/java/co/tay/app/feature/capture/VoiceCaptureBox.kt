package co.tay.app.feature.capture

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.tr
import co.tay.app.core.voice.MicPermissionDialogs
import co.tay.app.core.voice.SpeechConsentDialog
import co.tay.app.core.voice.WavFormat
import co.tay.app.core.voice.rememberMicPermission
import co.tay.app.data.remote.dto.SpeechConsent
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Square

/** What the voice box can ask its owner to do. */
data class VoiceCaptureActions(
    val onMic: () -> Unit,
    val setLanguage: (String) -> Unit,
    val retry: () -> Unit,
    val dictateOnDevice: () -> Unit,
    val allowTranscription: () -> Unit,
    val dismissNotices: () -> Unit,
    val dismissIssue: () -> Unit,
    /** The box left the screen: stop any recording. */
    val leave: () -> Unit,
)

/** The compact language selector shared by every voice box: Auto / English / Hindi / Marathi, plus the saved language if it is another. */
object VoiceChips {
    fun languageOptions(selected: String): List<String> {
        val base = listOf(VoiceLanguages.AUTO, "en-IN", "hi-IN", "mr-IN")
        return if (selected in base || VoiceLanguages.all.none { it.code == selected }) base else base + selected
    }

    fun chipLabel(code: String): String = if (code == VoiceLanguages.AUTO) "Auto" else VoiceLanguages.shortLabel(code)
}

/**
 * The AI voice/typing box used across the app (Accounts quick-add, Assign tasks, ...): a text field with the microphone inside
 * it, the voice-language chips, the status banners and the line saying what will happen. One look, one behaviour.
 *
 * [buttons] is the owner's action row (e.g. "Add" + "Add manually"); it sits between the status area and the hint, as everywhere.
 * [busy] disables the field and the microphone while the owner is parsing or saving.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VoiceCaptureBox(
    state: VoiceInputState,
    actions: VoiceCaptureActions,
    onText: (String) -> Unit,
    placeholder: String,
    fieldDescription: String,
    micDescription: String,
    idleHint: String,
    offlineHint: String,
    modifier: Modifier = Modifier,
    busy: Boolean = false,
    onSubmit: () -> Unit = {},
    buttons: @Composable () -> Unit,
) {
    val c = TayTheme.colors
    // The microphone cannot keep running behind a screen or card that went away.
    DisposableEffect(Unit) { onDispose { actions.leave() } }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(10.dp)) {
        TayTextField(
            value = if (state.dictating && state.interim.isNotBlank()) "${state.text} ${state.interim}".trim() else state.text,
            onValueChange = onText,
            placeholder = placeholder,
            maxLength = 500,
            enabled = !busy && !state.listening && !state.transcribing,
            imeAction = ImeAction.Done,
            onImeAction = onSubmit,
            trailing = if (state.micUsable) ({
                TayIconButton(
                    if (state.listening) Lucide.Square else Lucide.Mic, if (state.listening) tr("Stop recording") else micDescription, actions.onMic,
                    enabled = (state.micAllowed && !busy) || state.isActive, tint = if (state.listening) c.danger else c.muted,
                )
            }) else null,
            modifier = Modifier.semantics { contentDescription = fieldDescription },
        )
        // Voice language: the same persisted choice as the Voice assistant and Settings, in one compact scrollable row.
        ChoiceChips(
            options = VoiceChips.languageOptions(state.language).map { Option(it, VoiceChips.chipLabel(it), enabled = !state.isActive && !state.transcribing) },
            selected = setOf(state.language), onToggle = actions.setLanguage, scrollable = true,
            modifier = Modifier.semantics { contentDescription = tr("Voice language") },
        )
        if (state.plan == VoiceMode.BlockedAutoOnDevice) {
            InfoBanner(VoicePlanner.AUTO_BLOCKED_MESSAGE, tone = Tone.Warning, icon = Lucide.CircleAlert)
            if (state.speechConfig?.enabled == true && state.online && state.speechConfig.consent.status != SpeechConsent.GRANTED) {
                TayButton(tr("Allow voice transcription"), actions.allowTranscription, size = ButtonSize.Sm, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Mic)
            }
        } else if (!state.micUsable) {
            InfoBanner(tr("Voice dictation isn't available on this device. Type instead."), tone = Tone.Warning, icon = Lucide.CircleAlert)
        }
        if (state.isRecording || state.transcribing) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                if (state.transcribing) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = c.brand)
                    Text(tr("Transcribing…"), style = MaterialTheme.typography.bodyMedium, color = c.fg)
                } else {
                    Box(Modifier.size(8.dp).clip(CircleShape).background(c.danger))
                    Text(tr("Recording ") + TranscribeLogic.clockWithLimit(state.elapsedMs, WavFormat.MAX_DURATION_MS), style = MaterialTheme.typography.labelLarge, color = c.danger)
                }
            }
        }
        state.recordingNotice?.let { InfoBanner(it, tone = Tone.Warning, icon = Lucide.Info) }
        state.transcribeNotice?.let { n ->
            InfoBanner(n.message, tone = if (n.canRetry) Tone.Warning else Tone.Danger, icon = Lucide.CircleAlert)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (n.canRetry && state.hasAudio) TayButton(tr("Retry"), actions.retry, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !state.transcribing)
                if (n.offerDictation) TayButton(tr("Dictate on this device instead"), actions.dictateOnDevice, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.Mic)
                TayButton(tr("Type instead"), actions.dismissNotices, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
        }
        if (!state.transcribing) state.detectedLanguage?.let { TayBadge(tr("Detected: {shortLabel}", "shortLabel" to VoiceLanguages.shortLabel(it)), tone = Tone.Info) }
        buttons()
        Text(
            when {
                state.dictating -> state.interim.ifBlank { tr("Listening…") }
                state.isRecording -> tr("Recording. Tap the stop button when you're done.")
                !state.online -> offlineHint
                else -> idleHint + (hint(state)?.let { " $it" } ?: "")
            },
            style = MaterialTheme.typography.bodySmall, color = if (state.listening) c.fg else c.subtle,
        )
        state.speechIssue?.let { issue ->
            InfoBanner(issue.message, tone = if (issue.fallbackToTyping) Tone.Danger else Tone.Warning, icon = Lucide.CircleAlert)
            if (issue.fallbackToTyping) TayButton(tr("Type instead"), actions.dismissIssue, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
        }
    }
}

/** The line under the mic: what will happen when it is tapped. Null when a banner already says it. */
private fun hint(state: VoiceInputState): String? = when {
    state.listening -> null
    state.plan == VoiceMode.BlockedAutoOnDevice -> null
    else -> VoicePlanner.hint(state.plan, state.language)
}

/**
 * Wires a [VoiceInputSession] into a screen the way Accounts does: the microphone permission flow, "stop when the app goes
 * to the background" and the speech config refresh. Returns the actions for [VoiceCaptureBox]. It does not read the session
 * state while composing, so typing into the box does not redraw the screen that hosts it; put [VoiceConsentDialogHost] next
 * to the box for the transcription consent dialog.
 */
@Composable
fun rememberVoiceCapture(session: VoiceInputSession): VoiceCaptureActions {
    val mic = rememberMicPermission()
    MicPermissionDialogs(mic)
    // The microphone cannot be used in the background: end dictation/recording (what was captured is kept).
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { session.onBackgrounded() }
    // Speech config (server transcription on/off, consent) is fetched when the screen opens; a failure (404 included) means "off".
    LifecycleEventEffect(Lifecycle.Event.ON_START) { session.refreshSpeechConfig() }
    LaunchedEffect(session) {
        session.events.collect { e ->
            when (e) {
                VoiceInputEvent.StartCapture -> mic.ensure { session.startCapture() }
            }
        }
    }
    return remember(session, mic) {
        VoiceCaptureActions(
            // Consent first, so the user is not sent through the permission flow for a feature they then decline.
            onMic = {
                val state = session.state.value
                when {
                    state.listening -> session.stopListening()
                    state.plan == VoiceMode.ConsentNeeded -> session.showConsent()
                    else -> mic.ensure { session.startCapture() }
                }
            },
            setLanguage = session::setLanguage, retry = session::retryTranscription, dictateOnDevice = session::dictateOnDevice,
            allowTranscription = session::showConsent, dismissNotices = session::dismissNotices, dismissIssue = session::dismissSpeechIssue,
            leave = session::onBackgrounded,
        )
    }
}

/** The "Allow voice transcription?" dialog of a [VoiceInputSession]; shows itself when the session asks for consent. */
@Composable
fun VoiceConsentDialogHost(session: VoiceInputSession) {
    val state by session.state.collectAsStateWithLifecycle()
    if (state.consentDialog) {
        state.speechConfig?.consent?.let { consent ->
            SpeechConsentDialog(consent.disclosure, state.consentBusy, state.consentError, onAllow = session::allowConsent, onNotNow = session::declineConsent)
        }
    }
}
