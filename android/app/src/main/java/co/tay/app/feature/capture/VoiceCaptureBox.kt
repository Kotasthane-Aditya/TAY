package co.tay.app.feature.capture

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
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
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.tr
import co.tay.app.core.voice.AudioVisualizer
import co.tay.app.core.voice.MicPermissionDialogs
import co.tay.app.core.voice.SpeechConsentDialog
import co.tay.app.core.voice.SpeechLogic
import co.tay.app.core.voice.rememberReducedMotion
import co.tay.app.core.voice.WavFormat
import co.tay.app.core.voice.rememberMicPermission
import co.tay.app.data.remote.dto.SpeechConsent
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Pause
import com.composables.icons.lucide.Play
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
    val pause: () -> Unit = {},
    val resume: () -> Unit = {},
    val stop: () -> Unit = {},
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
 * [buttons] is the owner's action row (e.g. "Add" + "Manual entry"); it sits between the status area and the hint, as everywhere.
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
    var mode by rememberSaveable { mutableStateOf(CaptureMode.Voice) }
    val liveText = if (state.dictating && state.interim.isNotBlank()) "${state.text} ${state.interim}".trim() else state.text
    // The microphone cannot keep running behind a screen or card that went away.
    DisposableEffect(Unit) { onDispose { actions.leave() } }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        ChoiceChips(
            options = listOf(Option(CaptureMode.Voice, tr("Voice"), enabled = true), Option(CaptureMode.Type, tr("Type"))),
            selected = setOf(mode), onToggle = { mode = it },
            modifier = Modifier.semantics { contentDescription = tr("Input mode") },
        )
        TayDropdown(
            options = VoiceLanguages.all.map { Option(it.code, it.label, hint = if (it.serverCapable) null else VoiceLanguages.ON_DEVICE_ONLY_HINT) },
            selected = state.language, onSelected = actions.setLanguage,
            label = tr("Voice language"), enabled = !state.isActive && !state.transcribing,
        )
        if (state.plan == VoiceMode.BlockedAutoOnDevice) {
            InfoBanner(VoicePlanner.AUTO_BLOCKED_MESSAGE, tone = Tone.Warning, icon = Lucide.CircleAlert)
            if (state.speechConfig?.enabled == true && state.online && state.speechConfig.consent.status != SpeechConsent.GRANTED) {
                TayButton(tr("Allow voice transcription"), actions.allowTranscription, size = ButtonSize.Sm, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Mic)
            }
        } else if (!state.micUsable && mode == CaptureMode.Voice) {
            InfoBanner(tr("Voice dictation isn't available on this device. Type instead."), tone = Tone.Warning, icon = Lucide.CircleAlert)
        }
        if (mode == CaptureMode.Voice) {
            val reduced = rememberReducedMotion()
            val pulse = rememberInfiniteTransition(label = "boxPulse")
            val ring by pulse.animateFloat(1f, 1.45f, infiniteRepeatable(tween(1400), RepeatMode.Restart), label = "boxRing")
            val ringAlpha by pulse.animateFloat(0.35f, 0f, infiniteRepeatable(tween(1400), RepeatMode.Restart), label = "boxRingAlpha")
            val micEnabled = (state.micAllowed && !busy && state.micUsable) || state.isActive
            val micLabel = when {
                state.listening -> tr("Stop recording")
                state.paused -> tr("Resume recording")
                else -> micDescription
            }
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.size(128.dp).alpha(if (micEnabled) 1f else 0.45f), contentAlignment = Alignment.Center) {
                    if (state.listening && !reduced) Box(Modifier.size(92.dp).scale(ring).alpha(ringAlpha).clip(CircleShape).background(c.brand))
                    if (state.listening) Box(Modifier.size(92.dp).scale(1f + state.level * 0.25f).alpha(0.18f).clip(CircleShape).background(c.danger))
                    Box(
                        Modifier.size(92.dp).clip(CircleShape).background(if (state.listening) c.danger else c.brand)
                            .clickable(enabled = micEnabled, role = Role.Button, onClickLabel = micLabel, onClick = actions.onMic)
                            .semantics { contentDescription = micLabel; if (!micEnabled) disabled() },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(if (state.listening) Lucide.Square else Lucide.Mic, null, Modifier.size(if (state.listening) 32.dp else 40.dp), tint = if (state.listening) androidx.compose.ui.graphics.Color.White else c.brandFg)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(when { state.listening -> c.danger; state.paused -> c.warning; else -> c.surface3 }))
                        Text(
                            when {
                                state.transcribing -> tr("Transcribing…")
                                state.listening -> if (state.isRecording) tr("Recording") else tr("Listening")
                                state.paused -> tr("Paused")
                                state.elapsedMs > 0 -> tr("Recorded")
                                else -> tr("Tap to speak")
                            },
                            style = MaterialTheme.typography.labelLarge, color = if (state.listening) c.danger else c.muted,
                        )
                    }
                    val clock = if (state.isRecording || (state.plan == VoiceMode.Server && state.elapsedMs > 0)) TranscribeLogic.clockWithLimit(state.elapsedMs, WavFormat.MAX_DURATION_MS) else SpeechLogic.clock(state.elapsedMs)
                    Text(clock, style = MaterialTheme.typography.labelLarge, color = c.fg)
                }
                AudioVisualizer(state.level, state.listening, Modifier.fillMaxWidth())
                if (state.isActive) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (state.listening) TayButton(tr("Pause"), actions.pause, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Pause)
                        else TayButton(tr("Resume"), actions.resume, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Play)
                        TayButton(tr("Stop"), actions.stop, variant = ButtonVariant.Danger, leadingIcon = Lucide.Square)
                    }
                }
            }
            if (state.transcribing) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = c.brand)
                    Text(tr("Transcribing…"), style = MaterialTheme.typography.bodyMedium, color = c.fg)
                }
            }
            TayTextField(
                value = liveText,
                onValueChange = onText,
                label = tr("Transcript"),
                placeholder = tr("Your words will appear here…"),
                singleLine = false,
                minLines = 3,
                maxLines = 6,
                maxLength = 500,
                enabled = !busy && !state.listening && !state.transcribing,
                imeAction = ImeAction.Done,
                onImeAction = onSubmit,
                modifier = Modifier.semantics { contentDescription = fieldDescription },
            )
        } else {
            TayTextField(
                value = liveText,
                onValueChange = onText,
                placeholder = placeholder,
                singleLine = false,
                minLines = 3,
                maxLines = 6,
                maxLength = 500,
                enabled = !busy && !state.listening && !state.transcribing,
                imeAction = ImeAction.Done,
                onImeAction = onSubmit,
                modifier = Modifier.semantics { contentDescription = fieldDescription },
            )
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
        if (!state.online) Text(offlineHint, style = MaterialTheme.typography.bodySmall, color = c.subtle)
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
                    state.paused -> mic.ensure { session.resumeCapture() }
                    state.plan == VoiceMode.ConsentNeeded -> session.showConsent()
                    else -> mic.ensure { session.startCapture() }
                }
            },
            setLanguage = session::setLanguage, retry = session::retryTranscription, dictateOnDevice = session::dictateOnDevice,
            allowTranscription = session::showConsent, dismissNotices = session::dismissNotices, dismissIssue = session::dismissSpeechIssue,
            leave = session::onBackgrounded,
            pause = session::pause,
            resume = { mic.ensure { session.resumeCapture() } },
            stop = session::stopListening,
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
