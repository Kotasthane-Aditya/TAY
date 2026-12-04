package co.tay.app.feature.auth.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.clickable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.feature.auth.PasswordRules
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.X
import co.tay.app.core.i18n.tr

/** Returns an action that moves focus to the next field (the design-system text fields do not do it on IME "Next"). */
@Composable
fun rememberMoveFocusDown(): () -> Unit {
    val fm = LocalFocusManager.current
    return remember(fm) { { fm.moveFocus(FocusDirection.Down) } }
}

/** Form-level message with an optional bold title (web `FormAlert`). Announced by screen readers. */
@Composable
fun FormAlert(message: String, modifier: Modifier = Modifier, title: String? = null, tone: Tone = Tone.Danger, extra: @Composable (() -> Unit)? = null) {
    val c = TayTheme.colors
    val (bg, fg) = when (tone) {
        Tone.Success -> c.successSoft to c.success
        Tone.Warning -> c.warningSoft to c.warning
        Tone.Info -> c.infoSoft to c.info
        else -> c.dangerSoft to c.danger
    }
    Row(
        modifier.fillMaxWidth().clip(AppShapes.control).background(bg).padding(12.dp).semantics { liveRegion = LiveRegionMode.Assertive },
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Lucide.CircleAlert, null, Modifier.size(18.dp).padding(top = 2.dp), tint = fg)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            title?.let { Text(it, style = MaterialTheme.typography.labelLarge, color = fg) }
            Text(message, style = MaterialTheme.typography.bodyMedium, color = fg)
            extra?.invoke()
        }
    }
}

/** Strength meter + the four rule checks (web `PasswordStrength`). */
@Composable
fun PasswordStrength(password: String, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    val score = PasswordRules.score(password)
    val label = PasswordRules.label(password)
    val barColor = when { score <= 2 -> c.danger; score == 3 -> c.warning; else -> c.success }
    Column(modifier.fillMaxWidth().semantics(mergeDescendants = true) { stateDescription = tr("Password strength: {label}", "label" to label) }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                repeat(5) { i ->
                    Box(Modifier.weight(1f).height(6.dp).clip(AppShapes.chip).background(if (i < score) barColor else c.surface3))
                }
            }
            Text(label, style = MaterialTheme.typography.labelMedium, color = c.muted, textAlign = TextAlign.End)
        }
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            PasswordRules.all.forEach { r ->
                val ok = r.test(password)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(if (ok) Lucide.Check else Lucide.X, null, Modifier.size(14.dp), tint = if (ok) c.success else c.subtle)
                    Text(if (ok) tr("{rule} (met)", "rule" to r.label) else tr("{rule} (not met)", "rule" to r.label), style = MaterialTheme.typography.bodySmall, color = if (ok) c.success else c.subtle)
                }
            }
        }
    }
}

/** "I agree to the Terms of Use and Privacy Policy" with tappable links. */
@Composable
fun TermsCheckbox(checked: Boolean, onCheckedChange: (Boolean) -> Unit, onOpenLink: (AuthLink) -> Unit, modifier: Modifier = Modifier, error: String? = null) {
    val c = TayTheme.colors
    val linkStyle = TextLinkStyles(SpanStyle(color = c.brandStrong, fontWeight = FontWeight.Medium, textDecoration = TextDecoration.Underline))
    val termsText = tr("Terms of Use")
    val privacyText = tr("Privacy Policy")
    // One whole-sentence key; the two link ranges are located by the placeholder values so any word order works.
    val sentence = tr("I agree to the {terms} and {privacy}", "terms" to termsText, "privacy" to privacyText)
    val text = buildAnnotatedString {
        append(sentence)
        val t = sentence.indexOf(termsText)
        if (t >= 0) {
            addLink(LinkAnnotation.Clickable("terms", linkStyle) { onOpenLink(AuthLink.Terms) }, t, t + termsText.length)
            val p = sentence.indexOf(privacyText, t + termsText.length).takeIf { it >= 0 } ?: sentence.indexOf(privacyText)
            if (p >= 0 && (p + privacyText.length <= t || p >= t + termsText.length)) {
                addLink(LinkAnnotation.Clickable("privacy", linkStyle) { onOpenLink(AuthLink.Privacy) }, p, p + privacyText.length)
            }
        }
    }
    Column(modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            Checkbox(checked, onCheckedChange, colors = CheckboxDefaults.colors(checkedColor = c.brand, checkmarkColor = c.brandFg, uncheckedColor = if (error != null) c.danger else c.borderStrong))
            Text(text, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, color = c.fg)
        }
        if (error != null) Text(error, style = MaterialTheme.typography.bodySmall, color = c.danger, modifier = Modifier.padding(start = 12.dp))
    }
}

/**
 * Six-box one-time-code entry backed by ONE text field, so paste, SMS autofill, backspace and TalkBack all behave like a
 * normal field. Only digits are accepted.
 */
@Composable
fun OtpCodeField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    length: Int = 6,
    enabled: Boolean = true,
    isError: Boolean = false,
    focusRequester: FocusRequester = remember { FocusRequester() },
    onDone: () -> Unit = {},
) {
    val c = TayTheme.colors
    var focused by remember { mutableStateOf(false) }
    BasicTextField(
        value = value,
        onValueChange = { onValueChange(it.filter(Char::isDigit).take(length)) },
        modifier = modifier.fillMaxWidth().focusRequester(focusRequester).onFocusChanged { focused = it.isFocused }
            .semantics { contentDescription = tr("Verification code, {entered} of {total} digits entered", "entered" to value.length, "total" to length) },
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
        cursorBrush = SolidColor(Color.Transparent),
        decorationBox = {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                repeat(length) { i ->
                    val active = focused && i == minOf(value.length, length - 1)
                    val border = when {
                        isError -> c.danger
                        active -> c.brand
                        i < value.length -> c.borderStrong
                        else -> c.border
                    }
                    Box(
                        Modifier.weight(1f).heightIn(min = 52.dp).clip(RoundedCornerShape(8.dp)).background(c.surface)
                            .border(BorderStroke(if (active) 2.dp else 1.dp, border), RoundedCornerShape(8.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(value.getOrNull(i)?.toString().orEmpty(), style = MaterialTheme.typography.titleLarge, color = c.fg)
                    }
                }
            }
        },
    )
}
