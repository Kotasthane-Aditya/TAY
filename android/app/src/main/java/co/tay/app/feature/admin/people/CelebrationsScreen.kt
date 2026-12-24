package co.tay.app.feature.admin.people

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.InlineLoader
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SectionTitle
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.isCompactWidth
import co.tay.app.core.navigation.AdminCelebrations
import co.tay.app.data.remote.dto.CelebrationItem
import co.tay.app.data.remote.dto.CelebrationsResponse
import co.tay.app.feature.capture.VoiceConsentDialogHost
import co.tay.app.feature.capture.rememberVoiceCapture
import co.tay.app.feature.celebrations.CelebrationQuickAddEvent
import co.tay.app.feature.celebrations.CelebrationQuickAddState
import co.tay.app.feature.celebrations.CelebrationQuickAddViewModel
import co.tay.app.feature.celebrations.MyCelebrationsState
import co.tay.app.feature.celebrations.MyCelebrationsViewModel
import co.tay.app.feature.celebrations.MyDatesActions
import co.tay.app.feature.celebrations.MyDatesDialogs
import co.tay.app.feature.celebrations.myDatesItems
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.User
import com.composables.icons.lucide.Cake
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mail
import com.composables.icons.lucide.PartyPopper
import com.composables.icons.lucide.UserCog
import java.time.LocalDate
import co.tay.app.core.i18n.tr

@Composable
fun CelebrationsScreen(
    vm: CelebrationsViewModel = hiltViewModel(),
    myVm: MyCelebrationsViewModel = hiltViewModel(),
    quickVm: CelebrationQuickAddViewModel = hiltViewModel(),
) {
    val state by vm.state.collectAsStateWithLifecycle()
    val org by vm.organization.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    val my by myVm.state.collectAsStateWithLifecycle()
    val quick by quickVm.state.collectAsStateWithLifecycle()
    // Same voice box wiring as the other AI boxes: permission flow, consent dialog, stop-on-leave.
    val voice = rememberVoiceCapture(quickVm.voice)
    VoiceConsentDialogHost(quickVm.voice)
    // A review that was saved shows up in the list straight away.
    LaunchedEffect(quickVm) {
        quickVm.events.collect { e -> when (e) { is CelebrationQuickAddEvent.Saved -> myVm.refresh() } }
    }
    val actions = remember(voice, myVm, quickVm) {
        MyDatesActions(
            voice = voice, setText = quickVm::setText, parse = quickVm::parse, editDraft = quickVm::edit,
            removeDraft = quickVm::remove, cancelReview = quickVm::cancelReview, saveReview = quickVm::save, openAdd = myVm::openAdd,
            openEdit = myVm::openEdit, askDelete = myVm::askDelete, retry = myVm::refresh, editForm = myVm::edit, saveForm = myVm::save,
            closeEditor = myVm::closeEditor, confirmDelete = myVm::confirmDelete, cancelDelete = myVm::cancelDelete,
        )
    }
    CelebrationsContent(state, org?.name, people, vm.canManage, vm.showTeam, vm, my, quick, actions)
}

@Composable
fun CelebrationsContent(
    state: CelebrationsUiState, orgName: String?, people: List<DirectoryEntry>, canManage: Boolean, showTeam: Boolean, vm: CelebrationsViewModel,
    my: MyCelebrationsState, quick: CelebrationQuickAddState, actions: MyDatesActions,
) {
    val emailOf = { id: String -> people.firstOrNull { it.id == id }?.email }
    val refreshing = (state.load as? Loadable.Content)?.refreshing == true || (my.load as? Loadable.Content)?.refreshing == true
    ScreenScaffold(title = tr("Birthdays & anniversaries")) { padding ->
        ContentWidth(Modifier.padding(padding)) {
            co.tay.app.core.designsystem.components.PullRefreshBox(refreshing, { actions.retry(); if (showTeam) vm.refresh() }) {
                LazyColumn(
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 4.dp, bottom = 32.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    myDatesItems(my, quick, actions)
                    if (showTeam) teamItems(state, my, orgName, canManage, vm, emailOf)
                }
            }
        }
    }
    MyDatesDialogs(my, actions)
    if (showTeam) state.missing?.let { MissingDatesSheet(it, vm) }
}

/** The team sections (business admins only): the window chips, today's celebrations and the birthday / anniversary columns. */
private fun LazyListScope.teamItems(state: CelebrationsUiState, my: MyCelebrationsState, orgName: String?, canManage: Boolean, vm: CelebrationsViewModel, emailOf: (String) -> String?) {
    item(key = "team-title") {
        val c = TayTheme.colors
        Column {
            Text(tr("Team"), style = MaterialTheme.typography.titleMedium, color = c.fg)
            Text(tr("Celebrate your people — only the day and month are shown, never the year or age."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
    when (val load = state.load) {
        Loadable.Loading -> item(key = "team-loading") { InlineLoader() }
        is Loadable.Failed -> item(key = "team-failed") { ErrorState(load.error, onRetry = vm::refresh) }
        is Loadable.Content -> {
            val personal = (my.load as? Loadable.Content)?.data.orEmpty()
                .filter { it.daysAway <= state.days }
            val extraBirthdays = personal.filter { it.kind == "birthday" }.map { e ->
                CelebrationItem(userId = "personal-${e.id}", name = e.name, avatarColor = "#d97706", designationName = e.note?.takeIf { it.isNotBlank() }, date = e.date, daysAway = e.daysAway)
            }
            val extraAnniversaries = personal.filter { it.kind == "anniversary" }.map { e ->
                CelebrationItem(userId = "personal-${e.id}", name = e.name, avatarColor = "#4f46e5", designationName = e.note?.takeIf { it.isNotBlank() }, date = e.date, daysAway = e.daysAway)
            }
            val data = load.data.copy(
                birthdays = (load.data.birthdays + extraBirthdays).sortedBy { it.daysAway },
                anniversaries = (load.data.anniversaries + extraAnniversaries).sortedBy { it.daysAway },
            )
            val todays = CelebrationRules.todays(data)
            item(key = "team-window") {
                ChoiceChips(
                    options = CELEBRATION_WINDOWS.map { Option(it, tr("{count} days", "count" to it)) }, selected = setOf(state.days),
                    onToggle = vm::setWindow,
                )
            }
            if (canManage && CelebrationRules.missingTotal(data) > 0) item(key = "team-missing") {
                InfoBanner(
                    CelebrationRules.missingMessage(data), tone = Tone.Info, icon = Lucide.UserCog,
                    action = { TayButton(tr("Add dates"), vm::openMissing, variant = ButtonVariant.Ghost, size = ButtonSize.Sm) },
                )
            }
            item(key = "team-today") {
                val c = TayTheme.colors
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(tr("Today"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    if (todays.isEmpty()) {
                        TayCard { EmptyState(tr("No celebrations today"), body = tr("Upcoming birthdays and work anniversaries are listed below."), icon = Lucide.Cake) }
                    } else {
                        todays.forEach { e -> TodayCard(e, orgName, emailOf(e.item.userId)) }
                    }
                }
            }
            item(key = "team-columns") { TeamColumns(state, data, orgName, emailOf, vm) }
        }
    }
}

@Composable
private fun TeamColumns(state: CelebrationsUiState, data: CelebrationsResponse, orgName: String?, emailOf: (String) -> String?, vm: CelebrationsViewModel) {
    if (isCompactWidth) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            ChoiceChips(
                options = listOf(
                    Option(CelebrationKind.Birthday, tr("Birthdays ({size})", "size" to data.birthdays.size)),
                    Option(CelebrationKind.Anniversary, tr("Work anniversaries ({size})", "size" to data.anniversaries.size)),
                ),
                selected = setOf(state.tab), onToggle = vm::setTab,
            )
            val kind = state.tab
            KindColumn(kind, if (kind == CelebrationKind.Birthday) data.birthdays else data.anniversaries, state.days, orgName, emailOf)
        }
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(Modifier.weight(1f)) { KindColumn(CelebrationKind.Birthday, data.birthdays, state.days, orgName, emailOf) }
            Column(Modifier.weight(1f)) { KindColumn(CelebrationKind.Anniversary, data.anniversaries, state.days, orgName, emailOf) }
        }
    }
}

@Composable
private fun wishesLauncher(): (CelebrationKind, CelebrationItem, String?, String?) -> Unit {
    val context = LocalContext.current
    return { kind, item, email, orgName ->
        val uri = Uri.parse(CelebrationRules.wishesMailto(kind, item, email, orgName))
        runCatching { context.startActivity(Intent(Intent.ACTION_SENDTO, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }
}

@Composable
fun KindIcon(kind: CelebrationKind, modifier: Modifier = Modifier, size: Dp = 16.dp) {
    val c = TayTheme.colors
    Icon(if (kind == CelebrationKind.Birthday) Lucide.Cake else Lucide.PartyPopper, null, modifier.size(size), tint = if (kind == CelebrationKind.Birthday) c.danger else c.brand)
}

@Composable
private fun TodayCard(e: CelebrationEntry, orgName: String?, email: String?) {
    val c = TayTheme.colors
    val send = wishesLauncher()
    val item = e.item
    Row(
        Modifier.fillMaxWidth().clip(AppShapes.card).border(BorderStroke(1.dp, if (e.kind == CelebrationKind.Birthday) c.danger.copy(alpha = 0.3f) else c.brand.copy(alpha = 0.3f)), AppShapes.card)
            .padding(14.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Avatar(item.name, item.avatarColor, size = 48.dp)
        Column(Modifier.weight(1f)) {
            Text(item.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
            item.designationName?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                KindIcon(e.kind)
                Text(CelebrationRules.occasion(e.kind, item, orgName), style = MaterialTheme.typography.labelLarge, color = c.fg)
            }
        }
        TayButton(tr("Send wishes"), { send(e.kind, item, email, orgName) }, size = ButtonSize.Sm, leadingIcon = Lucide.Mail)
    }
}

@Composable
private fun KindColumn(kind: CelebrationKind, items: List<CelebrationItem>, days: Int, orgName: String?, emailOf: (String) -> String?) {
    val c = TayTheme.colors
    val week = CelebrationRules.thisWeek(items)
    val later = CelebrationRules.later(items)
    TayCard(contentPadding = 0.dp) {
        Column {
            Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                KindIcon(kind)
                CardHeader(if (kind == CelebrationKind.Birthday) tr("Birthdays") else tr("Work anniversaries"), subtitle = tr("Next {days} days", "days" to days))
            }
            TayDivider()
            if (week.isEmpty() && later.isEmpty()) {
                EmptyState(if (kind == CelebrationKind.Birthday) tr("No upcoming birthdays") else tr("No upcoming anniversaries"), body = tr("Nothing in the next {days} days.", "days" to days))
            } else {
                GroupBlock(tr("This week"), week, kind, orgName, emailOf, tr("Nothing else this week."))
                if (days > 7) GroupBlock(tr("Later in the next {days} days", "days" to days), later, kind, orgName, emailOf, tr("Nothing later in this period."))
            }
        }
    }
}

@Composable
private fun GroupBlock(label: String, items: List<CelebrationItem>, kind: CelebrationKind, orgName: String?, emailOf: (String) -> String?, empty: String) {
    val c = TayTheme.colors
    Column {
        Row(Modifier.fillMaxWidth().background(c.surface2).padding(horizontal = 16.dp, vertical = 6.dp)) { SectionTitle(label) }
        if (items.isEmpty()) Text(empty, Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium, color = c.muted)
        else items.forEachIndexed { i, item ->
            if (i > 0) TayDivider()
            CelebrationRow(kind, item, orgName, emailOf(item.userId), compact = false)
        }
    }
}

/** One row of a celebrations list; [compact] drops the designation and the mail action (dashboard card). */
@Composable
fun CelebrationRow(kind: CelebrationKind, item: CelebrationItem, orgName: String?, email: String?, compact: Boolean, modifier: Modifier = Modifier) {
    val c = TayTheme.colors
    val send = wishesLauncher()
    Row(modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Avatar(item.name, item.avatarColor, size = if (compact) 30.dp else 36.dp)
        Column(Modifier.weight(1f)) {
            Text(item.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                KindIcon(kind, size = 14.dp)
                Text(
                    CelebrationRules.occasion(kind, item, orgName) + if (!compact && item.designationName != null) " · ${item.designationName}" else "",
                    style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 2, overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
            TayBadge(CelebrationRules.whenLabel(item.daysAway), tone = if (item.daysAway == 0) Tone.Success else if (item.daysAway < 7) Tone.Brand else Tone.Neutral)
            Text(CelebrationRules.dayMonth(item.date), style = MaterialTheme.typography.labelSmall, color = c.subtle)
        }
        if (!compact) {
            co.tay.app.core.designsystem.components.TayIconButton(Lucide.Mail, tr("Send wishes to {name}", "name" to item.name), { send(kind, item, email, orgName) })
        }
    }
}

// ====================================================================== fill missing dates

@Composable
private fun MissingDatesSheet(m: MissingDatesState, vm: CelebrationsViewModel) {
    val c = TayTheme.colors
    TayBottomSheet(onDismiss = vm::closeMissing, title = tr("Add missing dates")) {
        Text(
            tr("Employees without a date of birth or joining date. Tap a person to add them — only the day and month are shown to colleagues."),
            Modifier.padding(horizontal = 16.dp, vertical = 4.dp), style = MaterialTheme.typography.bodySmall, color = c.subtle,
        )
        when (val list = m.employees) {
            Loadable.Loading -> InlineLoader()
            is Loadable.Failed -> ErrorState(list.error, onRetry = vm::retryMissing)
            is Loadable.Content -> {
                if (list.data.isEmpty()) EmptyState(tr("Everyone has their dates"), icon = Lucide.Cake)
                else LazyColumn(Modifier.weight(1f, fill = false)) {
                    items(list.data, key = { it.id }) { u -> MissingRow(u) { vm.pick(u) } }
                }
            }
        }
    }
    m.editing?.let { u ->
        val today = LocalDate.now()
        TayDialog(title = u.name, onDismiss = vm::closeEdit, confirmLabel = tr("Save"), onConfirm = { vm.saveDates() }, loading = m.saving, modifier = Modifier.padding(16.dp)) {
            DateField(m.dateOfBirth, vm::onDob, label = tr("Date of birth"), maxDate = today, error = m.errors["dateOfBirth"], hint = tr("Optional. Colleagues only see the day and month."), clearable = false)
            DateField(m.joinedOn, vm::onJoined, label = tr("Date of joining"), maxDate = today, error = m.errors["joinedOn"], hint = tr("Used for work anniversaries."), clearable = false)
        }
    }
}

@Composable
private fun MissingRow(u: User, onClick: () -> Unit) {
    val c = TayTheme.colors
    val missing = listOfNotNull(if (u.dateOfBirth.isNullOrEmpty()) tr("Date of birth") else null, if (u.joinedOn.isNullOrEmpty()) tr("Joining date") else null)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Avatar(u.name, u.avatarColor, size = 36.dp)
        Column(Modifier.weight(1f)) {
            Text(u.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(tr("Missing: {fields}", "fields" to missing.joinToString(", ")), style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
}

// ====================================================================== dashboard widget

/**
 * Compact "Today & this week" card for the admin dashboard (web `CelebrationsWidget`): up to 5 birthdays and work
 * anniversaries in the next 7 days. Renders nothing when the data cannot be loaded.
 */
@Composable
fun CelebrationsWidget(nav: NavHostController, modifier: Modifier = Modifier, vm: CelebrationsWidgetViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val org by vm.organization.collectAsStateWithLifecycle()
    if (state is Loadable.Failed) return
    val c = TayTheme.colors
    TayCard(modifier, contentPadding = 0.dp) {
        Column {
            Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Lucide.Cake, null, Modifier.size(16.dp), tint = c.danger)
                        Text(tr("Today & this week"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                    }
                    Text(tr("Birthdays and work anniversaries"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
                TayButton(tr("View all"), { nav.navigate(AdminCelebrations) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
            TayDivider()
            when (val s = state) {
                Loadable.Loading -> InlineLoader()
                is Loadable.Failed -> Unit
                is Loadable.Content -> {
                    val items = CelebrationRules.widgetItems(s.data)
                    if (items.isEmpty()) EmptyState(tr("Nothing to celebrate this week"), body = tr("Add dates of birth and joining dates on the Employees page."), icon = Lucide.Cake)
                    else items.forEachIndexed { i, e ->
                        if (i > 0) TayDivider()
                        CelebrationRow(e.kind, e.item, org?.name, null, compact = true)
                    }
                }
            }
        }
    }
}
