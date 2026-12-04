package co.tay.app.feature.tasks.voice

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.tr
import co.tay.app.feature.capture.VoiceCaptureActions
import co.tay.app.feature.capture.VoiceCaptureBox
import co.tay.app.feature.capture.VoiceConsentDialogHost
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Sparkles

/**
 * The AI voice / typing card of the task forms (New task, Assign tasks): the app-wide voice box, then "Fill form" and "Clear",
 * then what the assistant filled in. The same card everywhere, only the wording differs.
 *
 * It is its own composable on purpose: typing only redraws this card, not the whole form around it.
 *
 * @param onFill what "Fill form" (and the keyboard's Done) does, normally `voiceVm.fill(...)`.
 * @param reviewHint the end of the "Filled from what you said" line, e.g. "Review the form below, then press Create task."
 * @param assigneeHints show the "more than one person is called ..." line (only where people are matched).
 * @param warnNoAssignee also warn when no person was found: right on Assign tasks (someone must be chosen), wrong on New task
 *   (no name simply means the task is the person's own).
 */
@Composable
fun TaskVoiceCard(
    voiceVm: TaskVoiceViewModel,
    actions: VoiceCaptureActions,
    onFill: () -> Unit,
    placeholder: String,
    fieldDescription: String,
    micDescription: String,
    idleHint: String,
    offlineHint: String,
    reviewHint: String,
    modifier: Modifier = Modifier,
    assigneeHints: Boolean = false,
    warnNoAssignee: Boolean = assigneeHints,
) {
    val voiceState by voiceVm.state.collectAsStateWithLifecycle()
    VoiceConsentDialogHost(voiceVm.voice)
    TayCard(modifier) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            VoiceCaptureBox(
                state = voiceState.voice, actions = actions, onText = voiceVm::setText,
                placeholder = placeholder, fieldDescription = fieldDescription, micDescription = micDescription,
                idleHint = idleHint, offlineHint = offlineHint,
                busy = voiceState.busy, onSubmit = onFill,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TayButton(
                        tr("Fill form"), onFill, Modifier.weight(1f), loading = voiceState.busy,
                        enabled = !voiceState.busy && !voiceState.voice.isActive && !voiceState.voice.transcribing, leadingIcon = Lucide.Sparkles,
                    )
                    TayButton(
                        tr("Clear"), voiceVm::clear, Modifier.weight(1f), variant = ButtonVariant.Secondary,
                        enabled = !voiceState.busy && (voiceState.voice.text.isNotEmpty() || voiceState.result != null),
                    )
                }
            }
            voiceState.message?.let { InfoBanner(it, tone = Tone.Warning) }
            voiceState.result?.let { r ->
                InfoBanner(
                    tr("Filled from what you said: {fields}. {review}", "fields" to r.filled.joinToString(", "), "review" to reviewHint) +
                        (if (r.basicRules) " " + tr("(Read with built-in rules.)") else ""),
                    tone = Tone.Success, icon = Lucide.Sparkles,
                )
                if (assigneeHints) {
                    if (warnNoAssignee && r.assigneeIds.isEmpty()) InfoBanner(tr("No assignee was found in what you said. Choose people below."), tone = Tone.Warning)
                    if (r.ambiguous.isNotEmpty()) InfoBanner(tr("More than one person is called {names}. Pick the right one under Assignees.", "names" to r.ambiguous.joinToString(", ")), tone = Tone.Warning)
                }
            }
        }
    }
}
