package co.tay.app.feature.sync

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.network.NetworkMonitor
import co.tay.app.core.sync.OutboxItem
import co.tay.app.core.sync.OutboxState
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.SyncRepository
import co.tay.app.feature.capture.CaptureDrafts
import co.tay.app.feature.capture.DraftSummary
import co.tay.app.feature.capture.ReviewSession
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import javax.inject.Inject
import co.tay.app.core.i18n.tr

sealed interface SyncConfirm {
    data class DiscardOutbox(val seq: Long, val label: String) : SyncConfirm
    data class DeleteDraft(val id: String) : SyncConfirm
}

data class SyncUiState(
    val online: Boolean = true,
    val simulatedOffline: Boolean = false,
    val flushing: Boolean = false,
    val lastSyncAtMillis: Long? = null,
    val items: List<OutboxItem> = emptyList(),
    val drafts: List<DraftSummary> = emptyList(),
    val busySeq: Long? = null,
    val confirm: SyncConfirm? = null,
) {
    val queue: List<OutboxItem> get() = items.filter { it.state != OutboxState.Conflict }
    val conflicts: List<OutboxItem> get() = items.filter { it.state == OutboxState.Conflict }
    val ready: List<DraftSummary> get() = drafts.filter { it.readyForReview }
    val awaiting: List<DraftSummary> get() = drafts.filter { it.awaiting }
    val failed: List<DraftSummary> get() = drafts.filter { it.failed }
    /** Review first, then waiting, then failed (web order). */
    val orderedDrafts: List<DraftSummary> get() = ready + awaiting + failed
}

sealed interface SyncEvent { data object OpenReview : SyncEvent }

@HiltViewModel
class SyncViewModel @Inject constructor(
    private val sync: SyncRepository,
    private val ai: AiRepository,
    private val monitor: NetworkMonitor,
    private val session: ReviewSession,
    private val messenger: AppMessenger,
    private val json: Json,
) : ViewModel() {
    private val _state = MutableStateFlow(SyncUiState(online = monitor.isOnline.value, simulatedOffline = monitor.simulatedOffline.value))
    val state: StateFlow<SyncUiState> = _state.asStateFlow()
    private val _events = Channel<SyncEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    init {
        viewModelScope.launch { sync.items.collect { i -> _state.update { it.copy(items = i) } } }
        viewModelScope.launch { ai.observeDrafts().collect { d -> _state.update { it.copy(drafts = d.map { e -> CaptureDrafts.summary(e, json) }) } } }
        viewModelScope.launch { sync.flushing.collect { f -> _state.update { it.copy(flushing = f) } } }
        viewModelScope.launch { sync.lastSyncAtMillis.collect { t -> _state.update { it.copy(lastSyncAtMillis = t) } } }
        viewModelScope.launch { combine(monitor.isOnline, monitor.simulatedOffline) { o, s -> o to s }.collect { (o, s) -> _state.update { it.copy(online = o, simulatedOffline = s) } } }
    }

    fun syncNow() { viewModelScope.launch { runCatching { sync.syncNow() }.onFailure { messenger.error(tr("Sync failed"), it.message) } } }

    fun setSimulatedOffline(v: Boolean) = monitor.setSimulatedOffline(v)

    fun retry(item: OutboxItem) {
        viewModelScope.launch { if (item.state == OutboxState.Failed) sync.retry(item.seq) else sync.syncNow() }
    }

    fun resolve(seq: Long, keepMine: Boolean) {
        _state.update { it.copy(busySeq = seq) }
        viewModelScope.launch {
            runCatching { if (keepMine) sync.keepMine(seq) else sync.useServer(seq) }
                .onSuccess { messenger.success(if (keepMine) tr("Your change was re-applied") else tr("Server version kept")) }
                .onFailure { messenger.error(tr("Couldn't resolve conflict"), it.message) }
            _state.update { it.copy(busySeq = null) }
        }
    }

    fun askDiscard(item: OutboxItem) = _state.update { it.copy(confirm = SyncConfirm.DiscardOutbox(item.seq, item.label)) }
    fun askDeleteDraft(id: String) = _state.update { it.copy(confirm = SyncConfirm.DeleteDraft(id)) }
    fun dismissConfirm() = _state.update { it.copy(confirm = null) }

    fun confirm() {
        val c = _state.value.confirm ?: return
        _state.update { it.copy(confirm = null) }
        viewModelScope.launch {
            when (c) {
                is SyncConfirm.DiscardOutbox -> sync.discard(c.seq)
                is SyncConfirm.DeleteDraft -> ai.deleteDraft(c.id)
            }
        }
    }

    fun review(id: String) {
        viewModelScope.launch {
            val d = ai.getDraft(id) ?: return@launch
            if (session.openDraft(d)) _events.send(SyncEvent.OpenReview) else messenger.warning(tr("That capture isn't ready for review yet"))
        }
    }
}
