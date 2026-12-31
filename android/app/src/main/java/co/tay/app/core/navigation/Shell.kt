package co.tay.app.core.navigation

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.border
import androidx.compose.foundation.Image
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.IconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavDestination
import co.tay.app.R
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.User
import coil3.compose.AsyncImage
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.ChevronDown
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.LogOut
import com.composables.icons.lucide.Menu
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.RefreshCw
import com.composables.icons.lucide.TriangleAlert
import co.tay.app.core.i18n.tr
import co.tay.app.feature.capture.CaptureTarget
import co.tay.app.feature.capture.PendingCapturePrefill
import co.tay.app.core.utilities.BrandName

private fun roleLabel(role: SystemRole) = when (role) {
    SystemRole.Individual -> tr("Individual"); SystemRole.Admin -> tr("Administrator"); SystemRole.Manager -> tr("Manager"); SystemRole.Employee -> tr("Employee")
}

/** The tay mark, or the organisation's own logo (`branding.logoDataUrl`, a data: URL) when it has one. */
@Composable
fun BrandMark(org: Organization?, size: androidx.compose.ui.unit.Dp = 36.dp, modifier: Modifier = Modifier) {
    val logo = org?.branding?.logoDataUrl
    if (!logo.isNullOrBlank()) {
        AsyncImage(logo, contentDescription = null, modifier = modifier.size(size).clip(AppShapes.control), contentScale = ContentScale.Fit)
    } else {
        Image(painterResource(R.drawable.ic_tay_mark), contentDescription = null, modifier = modifier.size(size))
    }
}

/** Full navigation (web Sidebar): used as the permanent sidebar on wide windows and inside the modal drawer elsewhere. */
@Composable
fun NavSidebar(
    user: User,
    org: Organization?,
    current: NavDestination?,
    badges: Badges,
    themePref: ThemePref,
    onNavigate: (Any) -> Unit,
    onThemeChange: (ThemePref) -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = TayTheme.colors
    val settingsRouteActive = current.isRoute(Settings::class)
    val settingsChildActive = NavCatalog.settingsChildren.any { current.isRoute(it.route::class) }
    var settingsExpanded by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(settingsChildActive) {
        if (settingsChildActive) settingsExpanded = true
    }
    Column(modifier.fillMaxHeight().background(c.surface).windowInsetsPadding(WindowInsets.systemBars)) {
        Row(Modifier.padding(horizontal = 16.dp, vertical = 14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            BrandMark(org)
            Column(Modifier.weight(1f)) {
                Text(BrandName.display(org?.branding?.appName), style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(org?.name ?: tr("Personal workspace"), style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        TayDivider()
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(12.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            TayButton(tr("Capture task"), { onNavigate(Capture) }, Modifier.fillMaxWidth(), leadingIcon = Lucide.Mic)
            NavCatalog.sectionsFor(user).forEach { section ->
                val sectionExpandedState = rememberSaveable(section.title) { mutableStateOf(false) }
                val sectionActive = section.items.any { current.isRoute(it.route::class) }
                LaunchedEffect(section.title, sectionActive) {
                    if (sectionActive) sectionExpandedState.value = true
                }
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    if (section.collapsible && section.title != null) {
                        Row(
                            Modifier.fillMaxWidth().clip(AppShapes.control)
                                .clickable(role = Role.Button) { sectionExpandedState.value = !sectionExpandedState.value }
                                .heightIn(min = 40.dp).padding(horizontal = 12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(section.title.uppercase(), Modifier.weight(1f), style = MaterialTheme.typography.labelSmall, color = c.subtle)
                            Text("${section.items.size}", style = MaterialTheme.typography.labelSmall, color = c.subtle)
                            Icon(
                                Lucide.ChevronDown,
                                contentDescription = if (sectionExpandedState.value) tr("Collapse menu") else tr("Expand menu"),
                                modifier = Modifier.size(16.dp).rotate(if (sectionExpandedState.value) 180f else 0f),
                                tint = c.muted,
                            )
                        }
                    } else {
                        section.title?.let { Text(it.uppercase(), Modifier.padding(horizontal = 12.dp, vertical = 4.dp), style = MaterialTheme.typography.labelSmall, color = c.subtle) }
                    }
                    if (!section.collapsible || sectionExpandedState.value) section.items.forEach { e ->
                        if (e.route is Settings) {
                            val visibleSettingsChildren = NavCatalog.settingsChildren.filter { NavCatalog.visible(user, it) }
                            Row(
                                Modifier.fillMaxWidth().clip(AppShapes.control)
                                    .background(if (settingsRouteActive) c.brandSoftOpaque else androidx.compose.ui.graphics.Color.Transparent)
                                    .heightIn(min = 44.dp).padding(start = 12.dp, end = 4.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(e.icon, null, Modifier.size(18.dp), tint = if (settingsRouteActive) c.brandStrong else c.muted)
                                Text(
                                    e.label,
                                    Modifier.weight(1f).clickable(role = Role.Tab, onClick = { onNavigate(e.route) }).padding(start = 12.dp),
                                    style = MaterialTheme.typography.labelLarge,
                                    color = if (settingsRouteActive) c.brandStrong else c.muted,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text("${visibleSettingsChildren.size}", style = MaterialTheme.typography.labelSmall, color = c.subtle)
                                IconButton(onClick = { settingsExpanded = !settingsExpanded }, modifier = Modifier.size(36.dp)) {
                                    Icon(
                                        Lucide.ChevronDown,
                                        contentDescription = if (settingsExpanded) tr("Collapse settings menu") else tr("Expand settings menu"),
                                        modifier = Modifier.size(18.dp).rotate(if (settingsExpanded) 180f else 0f),
                                        tint = c.muted,
                                    )
                                }
                            }
                            if (settingsExpanded) {
                                visibleSettingsChildren.forEach { child ->
                                    SidebarItem(
                                        child,
                                        current.isRoute(child.route::class),
                                        badges.of(child.badge),
                                        nested = true,
                                    ) { onNavigate(child.route) }
                                }
                            }
                        } else {
                            val selected = current.isRoute(e.route::class)
                            SidebarItem(e, selected, badges.of(e.badge)) { onNavigate(e.route) }
                        }
                    }
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("HELP", Modifier.padding(horizontal = 12.dp, vertical = 4.dp), style = MaterialTheme.typography.labelSmall, color = c.subtle)
                listOf(tr("Support center") to "support", tr("Terms of use") to "terms", tr("Privacy policy") to "privacy").forEach { (label, doc) ->
                    Text(label, Modifier.fillMaxWidth().clip(AppShapes.control).clickable(role = Role.Button) { onNavigate(HelpDoc(doc)) }.heightIn(min = 44.dp).padding(horizontal = 12.dp, vertical = 12.dp), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                }
            }
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("APPEARANCE", Modifier.padding(horizontal = 12.dp, vertical = 4.dp), style = MaterialTheme.typography.labelSmall, color = c.subtle)
                ChoiceChips(
                    options = listOf(Option(ThemePref.Light, tr("Light")), Option(ThemePref.Dark, tr("Dark")), Option(ThemePref.System, tr("System"))),
                    selected = setOf(themePref), onToggle = onThemeChange,
                )
                TayButton(tr("Sign out"), onSignOut, Modifier.fillMaxWidth(), variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.LogOut)
            }
        }
        TayDivider()
        // Only the user row is pinned; theme and sign-out live at the end of the scrolling list so navigation keeps the height.
        Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Avatar(user.name, user.avatarColor, size = 36.dp)
            Column(Modifier.weight(1f)) {
                Text(user.name, style = MaterialTheme.typography.labelLarge, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(user.designationName ?: roleLabel(user.role), style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}

@Composable
private fun SidebarItem(e: NavEntry, selected: Boolean, badge: Int, nested: Boolean = false, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().padding(start = if (nested) 20.dp else 0.dp).clip(AppShapes.control)
            .background(if (selected) c.brandSoftOpaque else androidx.compose.ui.graphics.Color.Transparent)
            .clickable(role = Role.Tab, onClick = onClick)
            .semantics { this.selected = selected }
            .heightIn(min = 44.dp).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(e.icon, null, Modifier.size(18.dp), tint = if (selected) c.brandStrong else c.muted)
        Text(e.label, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = if (selected) c.brandStrong else c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (badge > 0) TayBadge(if (badge > 99) "99+" else "$badge", tone = Tone.Brand)
    }
}

@Composable
fun AppBottomBar(user: User, current: NavDestination?, badges: Badges, onNavigate: (Any) -> Unit, onMore: () -> Unit) {
    val c = TayTheme.colors
    NavigationBar(containerColor = c.surface, contentColor = c.muted) {
        NavCatalog.bottomTabs(user).forEach { e ->
            val selected = current.isRoute(e.route::class) || (e.route is Dashboard && current.isRoute(AdminDashboard::class))
            NavigationBarItem(
                modifier = Modifier.testTag("nav_${e.label}"),
                selected = selected, onClick = {
                    if (e.route is Capture) {
                        PendingCapturePrefill.sourceTarget = when {
                            current.isRoute(Meetings::class) -> CaptureTarget.Meeting
                            current.isRoute(Appointments::class) -> CaptureTarget.Appointment
                            else -> null
                        }
                    }
                    onNavigate(e.route)
                },
                icon = { TabIcon(e, badges.of(e.badge)) },
                label = { Text(e.label, maxLines = 1, style = MaterialTheme.typography.labelSmall) },
                colors = NavigationBarItemDefaults.colors(selectedIconColor = c.brandStrong, selectedTextColor = c.brandStrong, indicatorColor = c.brandSoftOpaque, unselectedIconColor = c.muted, unselectedTextColor = c.muted),
            )
        }
        NavigationBarItem(
            selected = false, onClick = onMore,
            icon = { Icon(Lucide.Menu, null) }, label = { Text(tr("More"), maxLines = 1, style = MaterialTheme.typography.labelSmall) },
            colors = NavigationBarItemDefaults.colors(unselectedIconColor = c.muted, unselectedTextColor = c.muted),
        )
    }
}

@Composable
fun AppRail(user: User, current: NavDestination?, badges: Badges, onNavigate: (Any) -> Unit, onMore: () -> Unit) {
    val c = TayTheme.colors
    NavigationRail(containerColor = c.surface, contentColor = c.muted, header = {
        androidx.compose.material3.IconButton(onClick = onMore) { Icon(Lucide.Menu, tr("Open navigation menu"), tint = c.fg) }
    }) {
        Spacer(Modifier.weight(1f))
        NavCatalog.bottomTabs(user).forEach { e ->
            val selected = current.isRoute(e.route::class) || (e.route is Dashboard && current.isRoute(AdminDashboard::class))
            NavigationRailItem(
                selected = selected, onClick = {
                    if (e.route is Capture) {
                        PendingCapturePrefill.sourceTarget = when {
                            current.isRoute(Meetings::class) -> CaptureTarget.Meeting
                            current.isRoute(Appointments::class) -> CaptureTarget.Appointment
                            else -> null
                        }
                    }
                    onNavigate(e.route)
                },
                icon = { TabIcon(e, badges.of(e.badge)) }, label = { Text(e.label, maxLines = 1, style = MaterialTheme.typography.labelSmall) },
                colors = NavigationRailItemDefaults.colors(selectedIconColor = c.brandStrong, selectedTextColor = c.brandStrong, indicatorColor = c.brandSoftOpaque, unselectedIconColor = c.muted, unselectedTextColor = c.muted),
            )
        }
        Spacer(Modifier.weight(1f))
    }
}

@Composable
private fun TabIcon(e: NavEntry, badge: Int) {
    if (badge > 0) BadgedBox(badge = { Badge { Text(if (badge > 99) "99+" else "$badge") } }) { Icon(e.icon, null) } else Icon(e.icon, null)
}

/** Slim status strip under the system bar: offline / syncing / conflicts. Tapping opens the Sync center. */
@Composable
fun SyncStatusBar(banner: SyncBanner, onOpen: () -> Unit, modifier: Modifier = Modifier) {
    if (!banner.visible) return
    val c = TayTheme.colors
    val (bg, fg, text, icon) = when {
        !banner.online -> Quad(c.warningSoft, c.warning, if (banner.pending > 0) tr("Offline · {pending} queued", "pending" to banner.pending) else tr("Offline"), Lucide.CloudOff)
        banner.conflicts > 0 -> Quad(c.dangerSoft, c.danger, tr("{count, plural, one {# conflict needs review} other {# conflicts need review}}", "count" to banner.conflicts), Lucide.TriangleAlert)
        banner.flushing -> Quad(c.infoSoft, c.info, tr("Syncing…"), Lucide.RefreshCw)
        else -> Quad(c.infoSoft, c.info, tr("{pending} waiting to sync", "pending" to banner.pending), Lucide.RefreshCw)
    }
    Row(
        modifier.fillMaxWidth().background(bg).clickable(role = Role.Button, onClick = onOpen).heightIn(min = 32.dp).padding(horizontal = 16.dp, vertical = 6.dp)
            .semantics { contentDescription = tr("{text}. Open sync center.", "text" to text) },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(icon, null, Modifier.size(14.dp), tint = fg)
        Text(text, style = MaterialTheme.typography.labelMedium, color = fg)
    }
}

private data class Quad<A, B, C, D>(val a: A, val b: B, val c: C, val d: D)
