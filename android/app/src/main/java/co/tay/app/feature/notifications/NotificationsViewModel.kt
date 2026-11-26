package co.tay.app.feature.notifications

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.notify.NotificationWorkScheduler
import co.tay.app.domain.model.AppNotification
import co.tay.app.domain.repository.NotificationRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class NotificationsUiState(
    val content: Loadable<List<AppNotification>> = Loadable.Loading,
    val unreadOnly: Boolean = false,
    val refreshing: Boolean = false,
    val markingAll: Boolean = false,
) {
    val list: List<AppNotification> get() = (content as? Loadable.Content)?.data.orEmpty()
    val unread: Int get() = list.count { !it.read }
}

interface NotificationsActions {
    fun setUnreadOnly(on: Boolean)
    fun refresh()
    fun retry()
    fun markAll()
    /** Marks one notification read (optimistically). */
    fun markRead(n: AppNotification)
}

@HiltViewModel
class NotificationsViewModel @Inject constructor(
    private val repo: NotificationRepository,
    private val messenger: AppMessenger,
    scheduler: NotificationWorkScheduler,
) : ViewModel(), NotificationsActions {
    private val _state = MutableStateFlow(NotificationsUiState())
    val state: StateFlow<NotificationsUiState> = _state.asStateFlow()

    init {
        // Opening the feed is a good moment to make sure background delivery is scheduled (idempotent).
        scheduler.schedule()
        load(silent = false)
    }

    private fun load(silent: Boolean, refreshing: Boolean = false) {
        viewModelScope.launch {
            if (!silent) _state.update { it.copy(content = Loadable.Loading) }
            _state.update { it.copy(refreshing = refreshing) }
            when (val r = repo.list()) {
                is AppResult.Success -> _state.update { it.copy(content = Loadable.Content(r.value), refreshing = false) }
                is AppResult.Failure -> _state.update { if (silent && it.content is Loadable.Content) it.copy(refreshing = false) else it.copy(content = Loadable.Failed(r.error), refreshing = false) }
            }
        }
    }

    override fun setUnreadOnly(on: Boolean) { _state.update { it.copy(unreadOnly = on) } }
    override fun refresh() = load(silent = true, refreshing = true)
    override fun retry() = load(silent = false)

    private fun markLocal(pred: (AppNotification) -> Boolean) = _state.update { s ->
        (s.content as? Loadable.Content)?.let { c -> s.copy(content = c.copy(data = c.data.map { if (pred(it)) it.copy(read = true) else it })) } ?: s
    }

    override fun markRead(n: AppNotification) {
        if (n.read) return
        markLocal { it.id == n.id }
        // Non-critical: the server shows it unread on the next load if this fails.
        viewModelScope.launch { repo.markRead(n.id) }
    }

    override fun markAll() {
        viewModelScope.launch {
            _state.update { it.copy(markingAll = true) }
            when (val r = repo.markAllRead()) {
                is AppResult.Success -> { markLocal { true }; messenger.success(tr("All caught up"), tr("Every notification is marked as read.")) }
                is AppResult.Failure -> messenger.error(tr("Could not mark as read"), r.error.message)
            }
            _state.update { it.copy(markingAll = false) }
        }
    }
}
