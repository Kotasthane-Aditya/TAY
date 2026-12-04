package co.tay.app.feature.notifications

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.notify.TaskNotifications
import kotlinx.coroutines.delay
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.Lifecycle
import androidx.compose.ui.platform.LocalContext
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SkeletonList
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.notify.rememberNotificationPermissionRequester
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.AppNotification
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.Bell
import com.composables.icons.lucide.BellOff
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.Cake
import com.composables.icons.lucide.CheckCheck
import com.composables.icons.lucide.Hourglass
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.OctagonAlert
import com.composables.icons.lucide.PencilLine
import com.composables.icons.lucide.UserPlus
import com.composables.icons.lucide.WifiOff
import co.tay.app.core.i18n.tr

@Composable
fun NotificationsScreen(onNavigate: (Any) -> Unit, vm: NotificationsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val requestPermission = rememberNotificationPermissionRequester()
    // Opening the feed is one of the two moments the app asks for the notification permission.
    LaunchedEffect(Unit) { requestPermission() }
    // System notifications can be off (permission denied, or switched off in system settings): say so instead of failing silently.
    var systemOff by remember { mutableStateOf(!TaskNotifications.canNotify(context)) }
    // The feed loads when the screen is created; keep it fresh when the app comes back to the front (for example after tapping a
    // system notification while this screen was already open) and every minute while it stays visible.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        systemOff = !TaskNotifications.canNotify(context)
        vm.refresh()
    }
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) { delay(REFRESH_INTERVAL_MS); vm.refresh() }
        }
    }
    NotificationsContent(state, vm, systemOff = systemOff, onTurnOn = { openSystemNotificationSettings(context) }) { n ->
        vm.markRead(n)
        co.tay.app.core.navigation.DeepLinks.fromWebPath(n.link)?.let(onNavigate)
    }
}

private const val REFRESH_INTERVAL_MS = 60_000L

private fun openSystemNotificationSettings(context: android.content.Context) {
    val intent = android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

private data class TypeMeta(val icon: ImageVector, val bg: @Composable () -> Color, val fg: @Composable () -> Color, val label: String)

@Composable
private fun metaFor(n: AppNotification): TypeMeta {
    val c = TayTheme.colors
    if (n.type == "system" && (n.link?.startsWith("/admin/celebrations") == true || n.link?.startsWith("/app/celebrations") == true)) return TypeMeta(Lucide.Cake, { c.dangerSoft }, { c.danger }, tr("Celebration"))
    return when (n.type) {
        "task_assigned" -> TypeMeta(Lucide.UserPlus, { c.brandSoftOpaque }, { c.brandStrong }, tr("Task assigned"))
        "task_updated" -> TypeMeta(Lucide.PencilLine, { c.infoSoft }, { c.info }, tr("Task updated"))
        "deadline_approaching" -> TypeMeta(Lucide.AlarmClock, { c.warningSoft }, { c.warning }, tr("Deadline approaching"))
        "follow_up_due" -> TypeMeta(Lucide.CalendarClock, { c.infoSoft }, { c.info }, tr("Follow-up due"))
        "task_overdue" -> TypeMeta(Lucide.OctagonAlert, { c.dangerSoft }, { c.danger }, tr("Overdue"))
        "extension" -> TypeMeta(Lucide.Hourglass, { c.warningSoft }, { c.warning }, tr("Extension"))
        "system" -> TypeMeta(Lucide.Info, { c.surface2 }, { c.muted }, tr("System"))
        else -> TypeMeta(Lucide.Bell, { c.surface2 }, { c.muted }, tr("Notification"))
    }
}

@Composable
fun NotificationsContent(state: NotificationsUiState, actions: NotificationsActions, systemOff: Boolean = false, onTurnOn: () -> Unit = {}, onOpen: (AppNotification) -> Unit) {
    val c = TayTheme.colors
    ScreenScaffold(tr("Notifications")) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            ContentWidth {
                Column(Modifier.padding(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (systemOff) InfoBanner(
                        tr("Phone notifications are off, so you won't be alerted when the app is closed. New items still appear here."),
                        tone = Tone.Warning, icon = Lucide.BellOff,
                        action = { TayButton(tr("Turn on"), onTurnOn, variant = ButtonVariant.Secondary, size = ButtonSize.Sm) },
                    )
                    if (state.content is Loadable.Content) Text(if (state.unread > 0) tr("{count} unread", "count" to state.unread) else tr("You’re all caught up"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        ChoiceChips(
                            options = listOf(Option(false, tr("All")), Option(true, if (state.unread > 0) tr("Unread ({count})", "count" to state.unread) else tr("Unread"))),
                            selected = setOf(state.unreadOnly), onToggle = actions::setUnreadOnly,
                        )
                        TayButton(tr("Mark all as read"), actions::markAll, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, loading = state.markingAll, enabled = state.unread > 0, leadingIcon = Lucide.CheckCheck)
                    }
                }
            }
            PullRefreshBox(state.refreshing, actions::refresh, Modifier.weight(1f).fillMaxWidth()) {
                when (val content = state.content) {
                    Loadable.Loading -> SkeletonList(5)
                    is Loadable.Failed -> if (content.error.isConnectivity) {
                        EmptyState(
                            tr("You’re offline"), icon = Lucide.WifiOff,
                            body = tr("Notifications are delivered from the server. Reminders for tasks saved on this device still work; reconnect to see new notifications."),
                            action = { TayButton(tr("Try again"), actions::retry, variant = ButtonVariant.Secondary) },
                        )
                    } else ErrorState(content.error, onRetry = actions::retry)
                    is Loadable.Content -> {
                        val groups = NotificationGrouping.group(content.data, state.unreadOnly)
                        if (groups.isEmpty()) {
                            EmptyState(
                                title = if (state.unreadOnly) tr("No unread notifications") else tr("No notifications yet"), icon = if (state.unreadOnly) Lucide.CheckCheck else Lucide.BellOff,
                                body = if (state.unreadOnly) tr("You’ve read everything. Nice work.") else tr("Assignments, approaching deadlines, follow-ups and extension decisions will appear here."),
                                action = if (state.unreadOnly && content.data.isNotEmpty()) ({ TayButton(tr("Show all"), { actions.setUnreadOnly(false) }, variant = ButtonVariant.Ghost) }) else null,
                            )
                        } else ContentWidth {
                            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = AppDimensions.gutter, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                                groups.forEach { (group, items) ->
                                    item(key = group.name) {
                                        Column {
                                            Text(group.title.uppercase(co.tay.app.core.i18n.I18n.formatLocale()), Modifier.padding(start = 4.dp, bottom = 6.dp), style = MaterialTheme.typography.labelSmall, color = c.subtle)
                                            Column(Modifier.fillMaxWidth().clip(AppShapes.card).background(c.surface)) {
                                                items.forEachIndexed { i, n -> if (i > 0) TayDivider(); NotificationRow(n) { onOpen(n) } }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NotificationRow(n: AppNotification, onOpen: () -> Unit) {
    val c = TayTheme.colors
    val meta = metaFor(n)
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).background(if (n.read) Color.Transparent else c.brandSoftOpaque.copy(alpha = 0.4f)).clickable(onClick = onOpen)
            .semantics { contentDescription = if (n.read) tr("{label}: {title}", "label" to meta.label, "title" to n.title) else tr("Unread. {label}: {title}", "label" to meta.label, "title" to n.title) }.padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top,
    ) {
        Box(Modifier.size(36.dp).clip(AppShapes.control).background(meta.bg()), contentAlignment = Alignment.Center) { Icon(meta.icon, null, Modifier.size(18.dp), tint = meta.fg()) }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(n.title, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium, fontWeight = if (n.read) FontWeight.Normal else FontWeight.SemiBold, color = c.fg)
                Text(Format.relative(n.at), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
            if (n.body.isNotBlank()) Text(n.body, style = MaterialTheme.typography.bodyMedium, color = c.muted)
        }
        if (!n.read) Box(Modifier.padding(top = 8.dp).size(8.dp).clip(CircleShape).background(c.brand))
    }
}
