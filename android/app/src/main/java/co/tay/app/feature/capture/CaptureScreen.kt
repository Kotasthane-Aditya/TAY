package co.tay.app.feature.capture

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.utilities.Format
import co.tay.app.core.voice.AudioVisualizer
import co.tay.app.core.voice.MicPermissionDialogs
import co.tay.app.core.voice.SpeechConsentDialog
import co.tay.app.core.voice.SpeechFailure
import co.tay.app.core.voice.WavFormat
import co.tay.app.core.voice.SpeechLogic
import co.tay.app.core.voice.SpeechState
import co.tay.app.core.voice.rememberMicPermission
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.core.voice.rememberReducedMotion
import com.composables.icons.lucide.ArrowRight
import com.composables.icons.lucide.CircleCheck
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.FileText
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Keyboard
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Pause
import com.composables.icons.lucide.Play
import com.composables.icons.lucide.RotateCcw
import com.composables.icons.lucide.Square
import com.composables.icons.lucide.WandSparkles

@Composable
fun CaptureScreen(onOpenReview: () -> Unit, onOpenForm: () -> Unit, onOpenSync: () -> Unit, vm: CaptureViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val mic = rememberMicPermission()
    val context = LocalContext.current
    LaunchedEffect(vm) {
        vm.events.collect {
            when (it) {
                CaptureEvent.OpenReview -> onOpenReview()
                CaptureEvent.StartCapture -> mic.ensure { vm.startCapture() }
            }
        }
    }
    // Speech config (server transcription on/off, consent) is fetched whenever the screen opens; a failure means "off".
    LifecycleEventEffect(Lifecycle.Event.ON_START) { vm.refreshSpeechConfig() }
    // The microphone cannot be used in the background: end dictation/recording (what was captured is kept).
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { vm.onBackgrounded() }
    MicPermissionDialogs(mic)
    if (state.consentDialog) {
        state.speechConfig?.consent?.let { consent ->
            SpeechConsentDialog(consent.disclosure, state.consentBusy, state.consentError, onAllow = vm::allowConsent, onNotNow = vm::declineConsent)
        }
    }
    CaptureContent(
        state = state,
        onMicClick = {
            when {
                state.listening -> vm.stop()
                state.paused -> mic.ensure { vm.resumeCapture() }
                // Consent first, so the user is not sent through the permission flow for a feature they then decline.
                state.plan == VoiceMode.ConsentNeeded -> vm.showConsent()
                else -> mic.ensure { vm.startCapture() }
            }
        },
        vm = CaptureActions(
            setMode = vm::setMode, setLanguage = vm::setLanguage, setTranscript = vm::setTranscript, pause = vm::pause, stop = vm::stop,
            resume = { mic.ensure { vm.resumeCapture() } }, reset = vm::reset, extract = vm::extract, startOver = vm::startOver,
            continueReview = vm::continueReview, openDraft = vm::openDraft, dismissSpeechIssue = vm::dismissSpeechIssue,
            openForm = onOpenForm, openSync = onOpenSync,
            retryTranscription = vm::retryTranscription, transcribeAs = vm::transcribeAs, dismissSuggestion = vm::dismissSuggestion,
            dictateOnDevice = vm::dictateOnDevice, allowTranscription = vm::showConsent,
            openLanguageSettings = { openDeviceLanguageSettings(context) },
        ),
    )
}

/** Best effort: the system voice-input / language settings, where a speech pack for Marathi/Hindi can be added. */
private fun openDeviceLanguageSettings(context: android.content.Context) {
    val candidates = listOf(android.provider.Settings.ACTION_VOICE_INPUT_SETTINGS, android.provider.Settings.ACTION_LOCALE_SETTINGS, android.provider.Settings.ACTION_SETTINGS)
    for (action in candidates) {
        val ok = runCatching { context.startActivity(android.content.Intent(action).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess
        if (ok) return
    }
}

data class CaptureActions(
    val setMode: (CaptureMode) -> Unit,
    val setLanguage: (String) -> Unit,
    val setTranscript: (String) -> Unit,
    val pause: () -> Unit,
    val stop: () -> Unit,
    val resume: () -> Unit,
    val reset: () -> Unit,
    val extract: () -> Unit,
    val startOver: () -> Unit,
    val continueReview: () -> Unit,
    val openDraft: (String) -> Unit,
    val dismissSpeechIssue: () -> Unit,
    val openForm: () -> Unit,
    val openSync: () -> Unit,
    val retryTranscription: () -> Unit,
    val transcribeAs: (String) -> Unit,
    val dismissSuggestion: () -> Unit,
    val dictateOnDevice: () -> Unit,
    val allowTranscription: () -> Unit,
    val openLanguageSettings: () -> Unit,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CaptureContent(state: CaptureUiState, onMicClick: () -> Unit, vm: CaptureActions) {
    val c = TayTheme.colors
    ScreenScaffold("Voice assistant") { padding ->
        ContentWidth(maxWidth = AppDimensions.FormMaxWidth + 160.dp) {
            if (state.queued) {
                QueuedCard(vm, Modifier.padding(padding).padding(AppDimensions.gutter))
                return@ContentWidth
            }
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().padding(padding).padding(horizontal = AppDimensions.gutter, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Text("Speak or type naturally. The assistant turns it into tasks you can review before saving.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                ChoiceChips(
                    options = listOf(Option(CaptureMode.Voice, "Voice", enabled = true), Option(CaptureMode.Type, "Type")),
                    selected = setOf(state.mode), onToggle = vm.setMode,
                    modifier = Modifier.semantics { contentDescription = "Input mode" },
                )
                if (state.hasResume) {
                    InfoBanner(
                        "You have ${reviewSummary(state.resumeTasks, state.resumeExpenses, state.resumeCelebrations)} waiting for review.", icon = Lucide.Info,
                        action = null,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton("Start over", vm.startOver, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                        TayButton("Continue reviewing", vm.continueReview, size = ButtonSize.Sm, leadingIcon = Lucide.ArrowRight)
                    }
                }
                if (!state.online) InfoBanner("You're offline. You can still capture. We'll extract tasks once you reconnect.", tone = Tone.Warning, icon = Lucide.CircleAlert)

                TayCard {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        TayDropdown(
                            options = VoiceLanguages.all.map { Option(it.code, it.label, hint = if (it.serverCapable) null else VoiceLanguages.ON_DEVICE_ONLY_HINT) },
                            selected = state.language, onSelected = vm.setLanguage,
                            label = "Voice language", enabled = !state.isActive && !state.transcribing,
                            hint = if (state.mode == CaptureMode.Voice) {
                                VoicePlanner.hint(state.plan, state.language).orEmpty().let { h -> (if (h.isEmpty()) "" else "$h ") + "Say several tasks, e.g. ‘…, and also …’. Each becomes its own task." }
                            } else null,
                        )
                        if (state.mode == CaptureMode.Voice) VoicePanel(state, onMicClick, vm)

                        if (state.mode == CaptureMode.Voice) TranscriptionStatus(state, vm)

                        if (state.mode == CaptureMode.Voice && state.speech != SpeechState.Idle) LiveTranscript(state)
                        else TayTextField(
                            value = state.transcript, onValueChange = vm.setTranscript,
                            label = if (state.mode == CaptureMode.Voice) "Transcript" else "Describe your tasks",
                            hint = if (state.mode == CaptureMode.Voice) "Fix anything the microphone misheard before extracting."
                            else "Write naturally. Mention deadlines, priority and who you're waiting on.",
                            placeholder = if (state.mode == CaptureMode.Voice) "Your words will appear here…"
                            else "e.g. Send the budget report to finance by Friday, it's urgent. Also follow up with the client next Tuesday.",
                            singleLine = false, minLines = 5, maxLines = 12, enabled = !state.extracting && !state.transcribing && !state.isRecording,
                            imeAction = androidx.compose.ui.text.input.ImeAction.Default,
                        )

                        state.error?.let { msg ->
                            InfoBanner(msg, tone = Tone.Danger, icon = Lucide.CircleAlert)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (state.aiUnavailable) TayButton("Use the form", vm.openForm, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                                TayButton("Retry", vm.extract, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = state.hasText && !state.extracting, leadingIcon = Lucide.RotateCcw)
                            }
                        }

                        TayDivider()
                        Row(
                            Modifier.heightIn(min = 48.dp).clickable(role = Role.Button, onClickLabel = "Create a task manually", onClick = vm.openForm),
                            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            Icon(Lucide.FileText, null, Modifier.size(16.dp), tint = c.muted)
                            Text("Prefer a form? Create task manually", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                        }
                        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            if ((state.transcript.isNotEmpty() || state.elapsedMs > 0 || state.hasAudio) && !state.isActive && !state.extracting && !state.transcribing) {
                                TayButton("Clear", vm.reset, variant = ButtonVariant.Ghost)
                            }
                            TayButton(
                                if (state.extracting) "Understanding your tasks…" else "Extract tasks", vm.extract, Modifier.weight(1f),
                                size = ButtonSize.Lg, loading = state.extracting, enabled = state.hasText && !state.extracting && !state.isActive && !state.transcribing,
                                leadingIcon = if (state.extracting) null else Lucide.WandSparkles,
                            )
                        }
                    }
                }

                DraftsCard(state, vm)
            }
        }
    }
}

@Composable
private fun QueuedCard(vm: CaptureActions, modifier: Modifier) {
    val c = TayTheme.colors
    TayCard(modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(Lucide.CircleCheck, null, Modifier.size(40.dp), tint = c.success)
            Text("Saved on this device", style = MaterialTheme.typography.titleMedium, color = c.fg)
            Text(
                "We'll extract tasks when you're back online and ask you to review them. Nothing is saved as a task until you confirm.",
                style = MaterialTheme.typography.bodyMedium, color = c.muted, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton("Open Sync Center", vm.openSync, variant = ButtonVariant.Secondary)
                TayButton("Capture another", vm.reset, leadingIcon = Lucide.Mic)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun VoicePanel(state: CaptureUiState, onMicClick: () -> Unit, vm: CaptureActions) {
    val c = TayTheme.colors
    val plan = state.plan
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
        // Server mode records with AudioRecord, so it does not need the platform recogniser.
        if (!state.speechAvailable && plan == VoiceMode.OnDevice) {
            InfoBanner("Voice dictation isn't available on this device. Type your tasks instead.", tone = Tone.Warning, icon = Lucide.CircleAlert)
            TayButton("Type instead", { vm.setMode(CaptureMode.Type) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Keyboard)
            return
        }
        if (plan == VoiceMode.BlockedAutoOnDevice) {
            InfoBanner(VoicePlanner.AUTO_BLOCKED_MESSAGE, tone = Tone.Warning, icon = Lucide.CircleAlert)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (state.speechConfig?.enabled == true && state.online && state.speechConfig.consent.status != SpeechConsent.GRANTED) {
                    TayButton("Allow voice transcription", vm.allowTranscription, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Mic)
                }
                TayButton("Type instead", { vm.setMode(CaptureMode.Type) }, variant = ButtonVariant.Ghost, leadingIcon = Lucide.Keyboard)
            }
        }
        MicButton(state, onMicClick)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(8.dp).clip(CircleShape).background(when { state.listening -> c.danger; state.paused -> c.warning; else -> c.surface3 }))
                Text(
                    when {
                        state.transcribing -> "Transcribing…"
                        state.listening -> if (state.isRecording) "Recording" else "Listening"
                        state.paused -> "Paused"
                        state.elapsedMs > 0 -> "Recorded"
                        else -> "Tap to speak"
                    },
                    style = MaterialTheme.typography.labelLarge, color = if (state.listening) c.danger else c.muted,
                )
            }
            val clock = if (state.isRecording || (plan == VoiceMode.Server && state.elapsedMs > 0)) TranscribeLogic.clockWithLimit(state.elapsedMs, WavFormat.MAX_DURATION_MS) else SpeechLogic.clock(state.elapsedMs)
            Text(
                clock, style = MaterialTheme.typography.labelLarge, color = c.fg,
                modifier = Modifier.semantics { contentDescription = "Elapsed $clock" },
            )
        }
        AudioVisualizer(state.level, state.listening, Modifier.fillMaxWidth())
        if (state.isActive) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (state.listening) TayButton("Pause", vm.pause, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Pause)
                else TayButton("Resume", vm.resume, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Play)
                TayButton("Stop", vm.stop, variant = ButtonVariant.Danger, leadingIcon = Lucide.Square)
            }
        }
        state.speechIssue?.let { issue ->
            InfoBanner(issue.message, tone = if (issue.fallbackToTyping) Tone.Danger else Tone.Warning, icon = Lucide.CircleAlert)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (issue.failure == SpeechFailure.LanguageUnsupported) {
                    TayButton("Device language settings", vm.openLanguageSettings, variant = ButtonVariant.Secondary)
                }
                if (issue.fallbackToTyping) TayButton("Type instead", { vm.dismissSpeechIssue(); vm.setMode(CaptureMode.Type) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Keyboard)
            }
        }
    }
}

/**
 * Everything the server transcription can tell the user (contract §5/§6): progress, notices from the recorder, failures
 * with Retry / Dictate on device / Type instead, the detected-language chip, the uncertain-language prompt, the one-tap
 * suggestion and the "may be incomplete" warning.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TranscriptionStatus(state: CaptureUiState, vm: CaptureActions) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (state.transcribing) {
            Row(
                Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically,
            ) {
                CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = c.brand)
                Text("Transcribing…", style = MaterialTheme.typography.bodyMedium, color = c.fg)
            }
        }
        state.recordingNotice?.let { InfoBanner(it, tone = Tone.Warning, icon = Lucide.Info) }
        state.transcribeNotice?.let { n ->
            InfoBanner(n.message, tone = if (n.canRetry) Tone.Warning else Tone.Danger, icon = Lucide.CircleAlert)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (n.canRetry && state.hasAudio) TayButton("Retry", vm.retryTranscription, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !state.transcribing, leadingIcon = Lucide.RotateCcw)
                if (n.offerDictation) TayButton("Dictate on this device instead", vm.dictateOnDevice, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.Mic)
                TayButton("Type instead", { vm.setMode(CaptureMode.Type) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Keyboard)
            }
        }
        if (!state.transcribing) {
            state.detectedLanguage?.let { TayBadge("Detected: ${VoiceLanguages.shortLabel(it)}", tone = Tone.Info) }
            if (state.languageUncertain && state.hasAudio) {
                InfoBanner("We couldn't tell which language this was. Check the text, or transcribe the recording again in a specific language.", tone = Tone.Warning, icon = Lucide.CircleAlert)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("mr-IN", "hi-IN", "en-IN").forEach { code ->
                        TayButton("Transcribe as ${VoiceLanguages.shortLabel(code)}", { vm.transcribeAs(code) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                    }
                }
            } else if (state.suggestedLanguage != null && state.hasAudio) {
                val label = VoiceLanguages.shortLabel(state.suggestedLanguage)
                InfoBanner("This sounds like $label. Transcribe it again as $label?", tone = Tone.Info, icon = Lucide.Info)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TayButton("Transcribe as $label", { vm.transcribeAs(state.suggestedLanguage) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                    TayButton("Keep as is", vm.dismissSuggestion, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                }
            }
            if (state.possiblyIncomplete) InfoBanner("Part of the recording may be missing. Check the text.", tone = Tone.Warning, icon = Lucide.CircleAlert)
        }
    }
}

@Composable
private fun MicButton(state: CaptureUiState, onClick: () -> Unit) {
    val c = TayTheme.colors
    val reduced = rememberReducedMotion()
    val pulse = rememberInfiniteTransition(label = "pulse")
    val ring by pulse.animateFloat(1f, 1.45f, infiniteRepeatable(tween(1400), RepeatMode.Restart), label = "ring")
    val ringAlpha by pulse.animateFloat(0.35f, 0f, infiniteRepeatable(tween(1400), RepeatMode.Restart), label = "ringAlpha")
    val label = when { state.listening -> "Stop recording"; state.paused -> "Resume recording"; else -> "Start recording" }
    // Stay clickable while recording/dictating (to stop); disabled for auto-detect without server, transcribing and extracting.
    val enabled = state.micEnabled || state.isActive
    Box(Modifier.size(136.dp).alpha(if (enabled) 1f else 0.45f), contentAlignment = Alignment.Center) {
        if (state.listening && !reduced) Box(Modifier.size(96.dp).scale(ring).alpha(ringAlpha).clip(CircleShape).background(c.brand))
        // The ring also scales with the live microphone level, so it reacts to the voice even with animations off.
        if (state.listening) Box(Modifier.size(96.dp).scale(1f + state.level * 0.25f).alpha(0.18f).clip(CircleShape).background(c.danger))
        Box(
            Modifier.size(96.dp).clip(CircleShape).background(if (state.listening) c.danger else c.brand)
                .clickable(enabled = enabled, role = Role.Button, onClickLabel = label, onClick = onClick)
                .semantics { contentDescription = label; if (!enabled) disabled() },
            contentAlignment = Alignment.Center,
        ) {
            Icon(if (state.listening) Lucide.Square else Lucide.Mic, null, Modifier.size(if (state.listening) 34.dp else 42.dp), tint = if (state.listening) androidx.compose.ui.graphics.Color.White else c.brandFg)
        }
    }
}

@Composable
private fun LiveTranscript(state: CaptureUiState) {
    val c = TayTheme.colors
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Live transcript", style = MaterialTheme.typography.labelLarge, color = c.fg)
        Column(
            Modifier.fillMaxWidth().heightIn(min = 96.dp).clip(AppShapes.control).background(c.surface2).border(1.dp, c.border, AppShapes.control).padding(12.dp)
                .semantics { liveRegion = LiveRegionMode.Polite },
        ) {
            if (state.transcript.isBlank() && state.interim.isBlank()) Text("Start speaking…", style = MaterialTheme.typography.bodyMedium, color = c.subtle)
            else Text(
                androidx.compose.ui.text.buildAnnotatedString {
                    append(state.transcript)
                    if (state.interim.isNotBlank()) {
                        if (state.transcript.isNotBlank()) append(" ")
                        withStyle(androidx.compose.ui.text.SpanStyle(color = c.muted, fontStyle = FontStyle.Italic)) { append(state.interim) }
                    }
                },
                style = MaterialTheme.typography.bodyMedium, color = c.fg,
            )
        }
    }
}

@Composable
private fun DraftsCard(state: CaptureUiState, vm: CaptureActions) {
    val ready = state.reviewDrafts
    if (ready.isEmpty() && state.awaitingDrafts == 0) return
    val c = TayTheme.colors
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(
                "Pending review", subtitle = "Captured offline. Tasks were extracted and need your confirmation.",
                action = if (ready.isNotEmpty()) ({ TayBadge("${ready.size}", tone = Tone.Brand) }) else null,
            )
            ready.forEachIndexed { i, d ->
                if (i > 0) TayDivider()
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("“${d.transcript}”", style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        Text(
                            "${if (d.source == CaptureSource.Voice) "Voice" else "Text"} · ${Format.relative(d.createdAt)} · ${reviewSummary(d.tasks, d.expenses, d.celebrations)} found",
                            style = MaterialTheme.typography.bodySmall, color = c.subtle,
                        )
                    }
                    TayButton("Review", { vm.openDraft(d.id) }, variant = ButtonVariant.Secondary, size = ButtonSize.Sm)
                }
            }
            if (state.awaitingDrafts > 0) {
                if (ready.isNotEmpty()) TayDivider()
                Row(Modifier.fillMaxWidth().clickable(onClick = vm.openSync).padding(16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("${state.awaitingDrafts} capture${if (state.awaitingDrafts == 1) "" else "s"} waiting for a connection", style = MaterialTheme.typography.bodyMedium, color = c.muted, modifier = Modifier.weight(1f))
                    Text("Sync Center", style = MaterialTheme.typography.labelLarge, color = c.brandStrong)
                }
            }
        }
    }
}
