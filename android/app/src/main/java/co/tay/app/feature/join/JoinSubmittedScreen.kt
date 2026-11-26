package co.tay.app.feature.join

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.AuthScaffold
import com.composables.icons.lucide.Clock
import com.composables.icons.lucide.LogIn
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.MailCheck
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.UserCheck
import co.tay.app.core.i18n.tr

/** Shown after a join request that needs administrator approval (public: the joiner has no session yet). */
@Composable
fun JoinSubmittedScreen(organizationName: String, onSignIn: () -> Unit, onOpenLink: (AuthLink) -> Unit) {
    val c = TayTheme.colors
    val org = organizationName.takeIf { it.isNotBlank() }
    val steps = listOf(
        Lucide.ShieldCheck to (org?.let { tr("An administrator at {org} reviews your request and confirms your post.", "org" to it) } ?: tr("An administrator reviews your request and confirms your post.")),
        Lucide.UserCheck to tr("Once approved, your access is set up automatically."),
        Lucide.LogIn to tr("Sign in with the email and password you used to join."),
    )
    AuthScaffold(onOpenLink = onOpenLink) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(56.dp).clip(CircleShape).background(c.brandSoftOpaque), contentAlignment = Alignment.Center) {
                Icon(Lucide.MailCheck, null, Modifier.size(28.dp), tint = c.brandStrong)
            }
            Text(org?.let { tr("Request sent to {org}", "org" to it) } ?: tr("Request sent"), style = MaterialTheme.typography.headlineSmall, color = c.fg, textAlign = TextAlign.Center)
            Text(
                tr("You’ll be able to sign in once an administrator approves it."), style = MaterialTheme.typography.bodyMedium, color = c.muted, textAlign = TextAlign.Center,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
            Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                steps.forEachIndexed { i, (icon, text) ->
                    Row(
                        Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).border(androidx.compose.foundation.BorderStroke(1.dp, c.border), AppShapes.control).padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Box(Modifier.size(24.dp).clip(CircleShape).background(c.surface), contentAlignment = Alignment.Center) {
                            Text("${i + 1}", style = MaterialTheme.typography.labelMedium, color = c.brandStrong)
                        }
                        Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg)
                        Icon(icon, null, Modifier.size(16.dp), tint = c.subtle)
                    }
                }
            }
            TayButton(tr("Go to sign in"), onSignIn, Modifier.fillMaxWidth(), size = ButtonSize.Lg, leadingIcon = Lucide.LogIn)
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
                Icon(Lucide.Clock, null, Modifier.size(14.dp).padding(top = 2.dp), tint = c.subtle)
                Text(tr("Approval usually takes a working day. Contact your administrator if it’s urgent."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
        }
    }
}
