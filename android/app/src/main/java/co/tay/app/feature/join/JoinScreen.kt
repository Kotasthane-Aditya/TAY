package co.tay.app.feature.join

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PasswordField
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.data.remote.dto.JoinInfoResponse
import co.tay.app.data.remote.dto.OtpChallenge
import co.tay.app.domain.model.User
import co.tay.app.feature.auth.components.AuthLink
import co.tay.app.feature.auth.components.FormAlert
import co.tay.app.feature.auth.components.PasswordStrength
import co.tay.app.feature.auth.components.TermsCheckbox
import co.tay.app.feature.auth.components.TayBrandHeader
import co.tay.app.feature.auth.components.rememberMoveFocusDown
import com.composables.icons.lucide.Building
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Link
import com.composables.icons.lucide.LogOut
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mail
import com.composables.icons.lucide.Phone
import com.composables.icons.lucide.CirclePlus
import com.composables.icons.lucide.Send
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.User as UserIcon
import com.composables.icons.lucide.UserPlus
import java.time.LocalDate
import co.tay.app.core.i18n.tr
import co.tay.app.core.utilities.BrandName

/**
 * Public company join page. The whole screen (including the app bar) is themed with the organisation's brand colour; the
 * theme preference is the device's light/dark setting because this page is shown before anyone is signed in.
 */
@Composable
fun JoinScreen(
    onBack: () -> Unit,
    onOtp: (OtpChallenge, String, String) -> Unit,
    onSubmitted: (String) -> Unit,
    onSignIn: () -> Unit,
    onGetHelp: () -> Unit,
    onOpenLink: (AuthLink) -> Unit,
    vm: JoinViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val user = LocalCurrentUser.current
    LaunchedEffect(vm) {
        vm.effects.collect { e ->
            when (e) {
                is JoinEffect.OpenOtp -> onOtp(e.challenge, e.email, e.token)
                is JoinEffect.Submitted -> onSubmitted(e.organizationName)
            }
        }
    }
    val info = (state.info as? Loadable.Content)?.data
    // isSystemInDarkTheme is read here so the branded theme follows the device (ThemePref.System resolves it too).
    @Suppress("UNUSED_VARIABLE") val dark = isSystemInDarkTheme()
    TayTheme(pref = ThemePref.System, brandHex = info?.organization?.primaryColor) {
        ScreenScaffold(title = info?.organization?.name ?: tr("Join your company"), onBack = onBack) { padding ->
            JoinBody(state, user, info, vm, padding, onSignIn, onGetHelp, onOpenLink)
        }
    }
}

@Composable
private fun JoinBody(
    state: JoinUiState,
    user: User?,
    info: JoinInfoResponse?,
    vm: JoinViewModel,
    padding: PaddingValues,
    onSignIn: () -> Unit,
    onGetHelp: () -> Unit,
    onOpenLink: (AuthLink) -> Unit,
) {
    Box(Modifier.fillMaxSize().padding(padding)) {
        when {
            state.invalidLink -> InvalidLink(onSignIn, onGetHelp)
            state.info is Loadable.Failed -> ErrorState(state.info.error, Modifier.fillMaxWidth(), onRetry = vm::load)
            info == null -> JoinSkeleton()
            else -> ContentWidth(maxWidth = AppDimensions.FormMaxWidth) {
                JoinForm(state, user, info, vm, onSignIn, onOpenLink)
            }
        }
    }
}

@Composable
private fun InvalidLink(onSignIn: () -> Unit, onGetHelp: () -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        EmptyState(
            title = tr("This join link isn’t valid"),
            body = tr("It may have been mistyped, turned off or replaced with a new link. Ask your administrator to share the current link."),
            icon = Lucide.Link,
            action = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TayButton(tr("Go to sign in"), onSignIn, variant = ButtonVariant.Secondary)
                    TayButton(tr("Get help"), onGetHelp, variant = ButtonVariant.Ghost)
                }
            },
        )
    }
}

@Composable
private fun JoinSkeleton() {
    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Skeleton(Modifier.fillMaxWidth(0.66f), height = 28.dp)
        Skeleton(Modifier.fillMaxWidth(0.5f), height = 16.dp)
        Skeleton(Modifier.fillMaxWidth(), height = 160.dp)
        Skeleton(Modifier.fillMaxWidth(), height = 44.dp)
    }
}

/** Decodes an organisation logo sent as a `data:` URL; null when it is missing or not a raster image (e.g. SVG). */
@Composable
private fun rememberLogo(dataUrl: String?): ImageBitmap? = remember(dataUrl) {
    runCatching {
        val b64 = dataUrl?.takeIf { it.startsWith("data:image/") }?.substringAfter("base64,", "")?.takeIf { it.isNotEmpty() } ?: return@runCatching null
        val bytes = Base64.decode(b64, Base64.DEFAULT)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (bounds.outWidth / sample > 256 || bounds.outHeight / sample > 256) sample *= 2
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
    }.getOrNull()
}

@Composable
private fun OrgHeader(info: JoinInfoResponse) {
    val c = TayTheme.colors
    val logo = rememberLogo(info.organization.logoDataUrl)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (logo != null) {
            Image(logo, contentDescription = null, modifier = Modifier.size(40.dp).clip(AppShapes.control), contentScale = ContentScale.Fit)
        } else {
            val initial = (info.organization.appName.ifBlank { info.organization.name }).firstOrNull()?.uppercase().orEmpty()
            Box(Modifier.size(40.dp).clip(AppShapes.control).background(c.brand), contentAlignment = Alignment.Center) {
                Text(initial, style = MaterialTheme.typography.titleMedium, color = c.brandFg)
            }
        }
        Column(Modifier.weight(1f)) {
            Text(BrandName.display(info.organization.appName), style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 1)
            Text(info.organization.name, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1)
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun JoinForm(state: JoinUiState, user: User?, info: JoinInfoResponse, vm: JoinViewModel, onSignIn: () -> Unit, onOpenLink: (AuthLink) -> Unit) {
    val c = TayTheme.colors
    val f = state.form
    val fields = state.fields
    val org = info.organization.name
    val signedIn = user != null
    val blocked = info.designations.isEmpty() && !info.allowNewDesignations
    val next = rememberMoveFocusDown()
    val today = remember { LocalDate.now() }
    val submit = { vm.submit(signedIn) }

    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).imePadding().padding(horizontal = AppDimensions.gutter, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        OrgHeader(info)
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(tr("You’re invited"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong)
            Text(tr("You’re joining {org}", "org" to org), style = MaterialTheme.typography.headlineSmall, color = c.fg)
            Text(tr("Create your account and tell us your post so the right people can assign you work."), style = MaterialTheme.typography.bodyMedium, color = c.muted)
        }

        if (user != null) {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Avatar(user.name, user.avatarColor, size = 40.dp)
                        Column(Modifier.weight(1f)) {
                            Text(tr("Joining as"), style = MaterialTheme.typography.bodySmall, color = c.muted)
                            Text(user.name, style = MaterialTheme.typography.labelLarge, color = c.fg, maxLines = 1)
                            if (user.email.isNotBlank()) Text(user.email, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1)
                        }
                    }
                    TayButton(tr("Use a different account"), vm::signOut, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.LogOut)
                    if (user.orgId != null) {
                        Text(tr("This account already belongs to an organisation. Sign out and use a different email to join {org}.", "org" to org), style = MaterialTheme.typography.bodySmall, color = c.warning)
                    }
                }
            }
        } else {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text(tr("Your account"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    TayTextField(f.name, vm::onName, label = tr("Full name"), leadingIcon = Lucide.UserIcon, required = true, error = fields["name"], onImeAction = next, enabled = !state.busy)
                    TayTextField(f.email, vm::onEmail, label = tr("Work email"), leadingIcon = Lucide.Mail, required = true, error = fields["email"], keyboardType = KeyboardType.Email, onImeAction = next, enabled = !state.busy)
                    TayTextField(
                        f.phone, vm::onPhone, label = tr("Phone (optional)"), placeholder = "+91 98765 43210", leadingIcon = Lucide.Phone, error = fields["phone"],
                        keyboardType = KeyboardType.Phone, onImeAction = next, enabled = !state.busy,
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        PasswordField(
                            f.password, vm::onPassword, error = fields["password"], hint = tr("Already have an account with this email? Enter that account’s password."),
                            imeAction = ImeAction.Next, onImeAction = next,
                        )
                        if (state.existingAccount) {
                            Text(tr("This email already has an account — use that account’s password."), style = MaterialTheme.typography.bodySmall, color = c.muted)
                        }
                        PasswordStrength(f.password)
                    }
                    PasswordField(f.confirm, vm::onConfirm, label = tr("Confirm password"), error = fields["confirm"], imeAction = ImeAction.Next, onImeAction = next)
                }
            }
        }

        TayCard {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(tr("Your post"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    Text(tr("Pick the position you hold at {org}. Posts are shown in reporting order.", "org" to org), style = MaterialTheme.typography.bodySmall, color = c.muted)
                }
                if (blocked) {
                    FormAlert(tr("{org} hasn’t set up its posts yet. Ask your administrator to add them, then open this link again.", "org" to org))
                } else {
                    DesignationPickerField(
                        info.designations, f.post, vm::onPost, label = tr("Post"), placeholder = tr("Choose your post"), required = true, error = fields["post"],
                        extraOption = if (info.allowNewDesignations) ExtraPostOption(NEW_POST, tr("My post isn’t listed"), tr("Add it — your administrator will review it"), Lucide.CirclePlus) else null,
                        enabled = !state.busy,
                    )
                }
                if (f.post == NEW_POST) {
                    Column(
                        Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).border(androidx.compose.foundation.BorderStroke(1.dp, c.borderStrong), AppShapes.control).padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        TayTextField(f.newName, vm::onNewName, label = tr("New post name"), placeholder = tr("e.g. Procurement Executive"), required = true, error = fields["newName"], maxLength = 80, onImeAction = next)
                        DesignationPickerField(
                            info.designations, f.newParentId, vm::onNewParent, label = tr("Reports to"), placeholder = tr("Not sure"), error = fields["newParentId"], noneLabel = tr("Not sure"),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
                            Icon(Lucide.Info, null, Modifier.size(14.dp).padding(top = 2.dp), tint = c.subtle)
                            Text(tr("Your administrator will review new posts."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        }
                    }
                }
                if (info.departments.isNotEmpty()) {
                    TayDropdown(
                        options = listOf(Option<String?>(null, tr("None"))) + info.departments.map { Option<String?>(it.id, it.name) }, selected = f.departmentId,
                        onSelected = vm::onDepartment, label = tr("Department (optional)"), placeholder = tr("Select department"), error = fields["departmentId"],
                    )
                }
                DateField(
                    f.dateOfBirth?.let(::parseDate), { vm.onDateOfBirth(it?.toString()) }, label = tr("Date of birth (optional)"), error = fields["dateOfBirth"],
                    hint = tr("Only the day and month are shown to colleagues."), maxDate = today,
                )
                DateField(
                    f.joinedOn?.let(::parseDate), { vm.onJoinedOn(it?.toString()) }, label = tr("Date of joining (optional)"), error = fields["joinedOn"],
                    hint = tr("When you started at {org}.", "org" to org), maxDate = today,
                )
            }
        }

        if (info.requiresApproval) {
            FormAlert(tr("Your administrator will approve your request before you can sign in."), title = tr("Approval required"), tone = Tone.Info)
        }
        if (!signedIn) TermsCheckbox(f.accepted, vm::onAccepted, onOpenLink, error = fields["terms"])
        state.error?.let { FormAlert(it) }

        TayButton(
            if (info.requiresApproval) tr("Send join request") else tr("Join {org}", "org" to org), submit, Modifier.fillMaxWidth(), size = ButtonSize.Lg,
            loading = state.busy, enabled = !blocked, leadingIcon = if (info.requiresApproval) Lucide.Send else Lucide.UserPlus,
        )
        if (!signedIn) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                Icon(Lucide.Building, null, Modifier.size(16.dp), tint = c.subtle)
                Text(tr("Already a member of {org}?", "org" to org), Modifier.padding(start = 6.dp), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                TextButton(onClick = onSignIn) { Text(tr("Sign in"), style = MaterialTheme.typography.labelLarge, color = c.brandStrong) }
            }
        }
        // Footer
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center, verticalArrangement = Arrangement.Center) {
            Text(tr("Powered by tay.co.in"), Modifier.padding(horizontal = 8.dp, vertical = 14.dp), style = MaterialTheme.typography.labelMedium, color = c.subtle)
            listOf(AuthLink.Terms, AuthLink.Privacy, AuthLink.Support).forEach { l ->
                TextButton(onClick = { onOpenLink(l) }) { Text(l.label, style = MaterialTheme.typography.labelMedium, color = c.subtle) }
            }
        }
    }
}

private fun parseDate(iso: String): LocalDate? = runCatching { LocalDate.parse(iso) }.getOrNull()
