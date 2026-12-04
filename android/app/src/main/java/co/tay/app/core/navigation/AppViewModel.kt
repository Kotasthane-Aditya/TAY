package co.tay.app.core.navigation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.getOrNull
import co.tay.app.core.datastore.UiPrefs
import co.tay.app.core.datastore.UserPreferences
import co.tay.app.core.designsystem.ThemePref
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.session.SessionManager
import co.tay.app.core.session.SessionState
import co.tay.app.core.sync.OutboxState
import co.tay.app.data.local.DraftStatus
import co.tay.app.domain.model.ExtensionStatus
import co.tay.app.domain.model.Perm
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.ExtensionRepository
import co.tay.app.domain.repository.HierarchyRepository
import co.tay.app.domain.repository.NotificationRepository
import co.tay.app.domain.repository.SyncRepository
import co.tay.app.domain.repository.TaskRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class Badges(val notifications: Int = 0, val extensions: Int = 0, val joinRequests: Int = 0, val sync: Int = 0) {
    fun of(key: BadgeKey?): Int = when (key) {
        BadgeKey.Notifications -> notifications; BadgeKey.Extensions -> extensions; BadgeKey.JoinRequests -> joinRequests; BadgeKey.Sync -> sync; null -> 0
    }
}

data class SyncBanner(val online: Boolean, val pending: Int, val conflicts: Int, val flushing: Boolean, val reviewDrafts: Int) {
    val visible: Boolean get() = !online || pending > 0 || conflicts > 0 || flushing
}

/** Root state: session, preferences, global badges, sync status, toasts. */
@OptIn(ExperimentalCoroutinesApi::class)
@HiltViewModel
class AppViewModel @Inject constructor(
    private val session: SessionManager,
    private val prefs: UserPreferences,
    private val authRepo: AuthRepository,
    private val messenger: AppMessenger,
    monitor: NetworkMonitor,
    sync: SyncRepository,
    ai: AiRepository,
    tasks: TaskRepository,
    private val notifications: NotificationRepository,
    private val extensions: ExtensionRepository,
    private val hierarchy: HierarchyRepository,
) : ViewModel() {
    val sessionState: StateFlow<SessionState> = session.state
    val uiPrefs: StateFlow<UiPrefs> = prefs.flow.stateIn(viewModelScope, SharingStarted.Eagerly, UiPrefs())
    val messages = messenger.messages
    val online: StateFlow<Boolean> = monitor.isOnline

    val syncBanner: StateFlow<SyncBanner> = combine(monitor.isOnline, sync.items, sync.flushing, ai.observeDrafts()) { online, items, flushing, drafts ->
        SyncBanner(
            online = online,
            pending = items.count { it.state != OutboxState.Conflict },
            conflicts = items.count { it.state == OutboxState.Conflict },
            flushing = flushing,
            reviewDrafts = drafts.count { it.status == DraftStatus.READY },
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), SyncBanner(true, 0, 0, false, 0))

    private val tick = MutableStateFlow(0)
    private val serverBadges: StateFlow<Badges> =
        combine(session.state, monitor.isOnline, tasks.revision, tick) { s, online, _, _ -> (s as? SessionState.Authenticated)?.takeIf { online } }
            .flatMapLatest { auth ->
                flow {
                    emit(Badges())
                    if (auth != null) emit(loadBadges(auth.user.orgId, auth.user.permissions))
                }
            }
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Badges())

    val badges: StateFlow<Badges> = combine(serverBadges, syncBanner) { b, s -> b.copy(sync = s.pending + s.conflicts + s.reviewDrafts) }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), Badges())

    private suspend fun loadBadges(orgId: String?, permissions: List<String>): Badges {
        val n = notifications.list().getOrNull()?.count { !it.read } ?: 0
        val e = if (Perm.EXTENSION_APPROVE in permissions) extensions.list(listOf(ExtensionStatus.Pending)).getOrNull()?.size ?: 0 else 0
        val j = if (orgId != null && Perm.EMPLOYEE_MANAGE in permissions) hierarchy.joinRequests().getOrNull()?.size ?: 0 else 0
        return Badges(notifications = n, extensions = e, joinRequests = j)
    }

    /** Called when the destination changes so badges stay fresh (like the web AppShell). */
    fun refreshBadges() { tick.value++ }

    fun bootstrap() { viewModelScope.launch { session.bootstrap() } }
    fun signOut() { viewModelScope.launch { authRepo.signOut() } }
    fun setTheme(value: ThemePref) { viewModelScope.launch { prefs.setTheme(value) } }
    fun notifySessionExpired() { messenger.info(tr("Your session has expired"), tr("Please sign in again.")) }
}
