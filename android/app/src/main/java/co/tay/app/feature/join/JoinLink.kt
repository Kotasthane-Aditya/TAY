package co.tay.app.feature.join

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.layout.fillMaxWidth
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.i18n.tr

/** Join-link parsing (web `extractJoinToken`). */
object JoinLink {
    private val IN_URL = Regex("/join/([A-Za-z0-9_-]+)")
    private val BARE = Regex("^[A-Za-z0-9_-]{4,}$")

    /**
     * Accepts a full link (`https://tay.co.in/join/abc123`, `tay://join/abc123`), a path (`/join/abc123`) or the bare code.
     * Returns null when nothing usable is found.
     */
    fun extractToken(input: String): String? {
        val s = input.trim()
        if (s.isEmpty()) return null
        IN_URL.find(s)?.let { return it.groupValues[1] }
        return if (BARE.matches(s)) s else null
    }

    val INVALID_INPUT_MESSAGE: String get() = tr("Paste the full link (…/join/…) or the code your administrator shared")
}

/** Dialog with a field that accepts the company join link or code and hands back the token. */
@Composable
fun PasteJoinLinkDialog(onDismiss: () -> Unit, onToken: (String) -> Unit) {
    var input by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf<String?>(null) }
    val submit = {
        val token = JoinLink.extractToken(input)
        if (token == null) error = JoinLink.INVALID_INPUT_MESSAGE else onToken(token)
    }
    TayDialog(title = tr("Join your company"), onDismiss = onDismiss, confirmLabel = tr("Open join page"), onConfirm = submit) {
        Text(tr("Paste the join link or code your administrator shared with you."))
        TayTextField(
            input, { input = it; error = null }, Modifier.fillMaxWidth(), label = tr("Company join link or code"), placeholder = "https://tay.co.in/join/…",
            error = error, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go, onImeAction = submit,
            hint = tr("Your administrator shares this link by email, chat or in person."),
        )
    }
}
