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
import com.composables.icons.lucide.Users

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
    /** New task's smart capture names its button differently ("Capture"): the sentence may become more than a filled form. */
    fillLabel: String? = null,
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
                        fillLabel ?: tr("Fill form"), onFill, Modifier.weight(1f), loading = voiceState.busy,
                        enabled = !voiceState.busy && !voiceState.voice.isActive && !voiceState.voice.transcribing, leadingIcon = Lucide.Sparkles,
                    )
                    TayButton(
                        tr("Clear"), voiceVm::clear, Modifier.weight(1f), variant = ButtonVariant.Secondary,
                        enabled = !voiceState.busy && (voiceState.voice.text.isNotEmpty() || voiceState.result != null),
                    )
                }
            }
            voiceState.message?.let { InfoBanner(it, tone = Tone.Warning) }
            // Smart capture (New task): what the assistant understood, in a few words.
            voiceState.understood?.let { InfoBanner(tr("Understood: {summary}.", "summary" to it), tone = Tone.Info, icon = Lucide.Sparkles) }
            voiceState.result?.let { r ->
                InfoBanner(
                    tr("Filled from what you said: {fields}. {review}", "fields" to r.filled.joinToString(", "), "review" to reviewHint) +
                        (if (r.basicRules) " " + tr("(Read with built-in rules.)") else ""),
                    tone = Tone.Success, icon = Lucide.Sparkles,
                )
                if (assigneeHints) {
                    // "all the Operations Executive people": say who that turned out to be, and warn about a post nobody holds.
                    r.posts.forEach { p ->
                        InfoBanner(tr("{post}: {count, plural, one {# person} other {# people}} will get this task.", "post" to p.name, "count" to p.count), tone = Tone.Info, icon = Lucide.Users)
                    }
                    r.emptyPosts.forEach { name ->
                        InfoBanner(tr("Nobody holds the post {post} yet, so nobody was assigned. Add people to it under Hierarchy, or pick people below.", "post" to name), tone = Tone.Warning)
                    }
                    if (warnNoAssignee && r.assigneeIds.isEmpty() && r.emptyPosts.isEmpty()) InfoBanner(tr("No assignee was found in what you said. Choose people below."), tone = Tone.Warning)
                    if (r.ambiguous.isNotEmpty()) InfoBanner(tr("More than one person is called {names}. Pick the right one under Assignees.", "names" to r.ambiguous.joinToString(", ")), tone = Tone.Warning)
                }
            }
        }
    }
}
