package co.tay.app.core.voice

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.data.remote.dto.SpeechDisclosure

/** Used only if the server sent an empty disclosure (it should always send one: contract §3). */
internal val FallbackDisclosure = SpeechDisclosure(
    title = "Allow voice transcription?",
    body = "To turn your recording into text, tay sends the audio to Google's Gemini service. The app does not store the recording.",
    bullets = listOf("Only while you record and stop.", "You can withdraw this any time in Settings."),
)

fun SpeechDisclosure.orFallback(): SpeechDisclosure = if (title.isBlank() && body.isBlank() && bullets.isEmpty()) FallbackDisclosure else this

/** The server's disclosure text (single source of truth for both clients): body paragraph plus bullets. */
@Composable
fun DisclosureBody(disclosure: SpeechDisclosure, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    val d = disclosure.orFallback()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (d.body.isNotBlank()) Text(d.body, style = MaterialTheme.typography.bodyMedium, color = c.fg)
        d.bullets.forEach { b ->
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("•", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                Text(b, style = MaterialTheme.typography.bodyMedium, color = c.muted, modifier = Modifier.padding(end = 4.dp))
            }
        }
    }
}

/** Consent dialog (contract §6 step 2): the server's disclosure, **Allow** / **Not now**. */
@Composable
fun SpeechConsentDialog(disclosure: SpeechDisclosure, busy: Boolean, error: String?, onAllow: () -> Unit, onNotNow: () -> Unit) {
    val d = disclosure.orFallback()
    TayDialog(
        title = d.title.ifBlank { FallbackDisclosure.title },
        onDismiss = onNotNow, confirmLabel = "Allow", onConfirm = onAllow, loading = busy, dismissLabel = "Not now",
    ) {
        DisclosureBody(d)
        error?.let { InfoBanner(it, tone = Tone.Danger) }
    }
}
