package co.tay.app.feature.celebrations

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.core.i18n.tr
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.domain.repository.CelebrationRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The add / edit form. [editingId] null = adding a new date. */
data class CelebrationEditor(
    val draft: CelebrationDraft,
    val editingId: String? = null,
    val errors: Map<String, String> = emptyMap(),
    val showErrors: Boolean = false,
    val saving: Boolean = false,
) {
    /** What the form says is wrong right now (live once the user pressed Save once, or the server answered). */
    val visibleErrors: Map<String, String> get() = errors + if (showErrors) MyCelebrationRules.issues(draft) else emptyMap()
}

data class MyCelebrationsState(
    val load: Loadable<List<MyCelebration>> = Loadable.Loading,
    val editor: CelebrationEditor? = null,
    /** The entry waiting for "Delete?" confirmation. */
    val deleting: MyCelebration? = null,
    val deleteBusy: Boolean = false,
) {
    val items: List<MyCelebration> get() = load.dataOrNull.orEmpty()
    val groups: CelebrationGroups get() = MyCelebrationRules.group(items)
}

/** "My dates": the user's own birthdays & anniversaries: list, add by hand, edit, delete. Voice/typing add lives in [CelebrationQuickAddViewModel]. */
@HiltViewModel
class MyCelebrationsViewModel @Inject constructor(
    private val repo: CelebrationRepository,
    private val messenger: AppMessenger,
) : ViewModel() {
    private val _state = MutableStateFlow(MyCelebrationsState())
    val state: StateFlow<MyCelebrationsState> = _state.asStateFlow()

    init { refresh() }

    fun refresh() {
        _state.update { s -> s.copy(load = s.load.dataOrNull?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch {
            when (val r = repo.list()) {
                is AppResult.Success -> _state.update { it.copy(load = Loadable.Content(MyCelebrationRules.sorted(r.value))) }
                is AppResult.Failure -> {
                    val had = _state.value.load.dataOrNull
                    _state.update { it.copy(load = had?.let { d -> Loadable.Content(d) } ?: Loadable.Failed(r.error)) }
                    if (had != null) messenger.error(r.error)
                }
            }
        }
    }

    // ---- add / edit form
    fun openAdd() = _state.update { it.copy(editor = CelebrationEditor(MyCelebrationRules.blank())) }
    fun openEdit(e: MyCelebration) = _state.update { it.copy(editor = CelebrationEditor(MyCelebrationRules.fromEntry(e), editingId = e.id)) }
    fun closeEditor() = _state.update { it.copy(editor = null) }

    /** Opens the manual form already filled with [draft] (from "the assistant found nothing" or a review). */
    fun openAddWith(draft: CelebrationDraft) = _state.update { it.copy(editor = CelebrationEditor(draft.copy(candidateId = "manual", source = "manual"))) }

    fun edit(change: (CelebrationDraft) -> CelebrationDraft) = _state.update { s ->
        s.copy(editor = s.editor?.let { ed -> ed.copy(draft = change(ed.draft), errors = emptyMap()) })
    }

    fun save() {
        val ed = _state.value.editor ?: return
        if (ed.saving) return
        val problems = MyCelebrationRules.issues(ed.draft)
        if (problems.isNotEmpty()) { _state.update { it.copy(editor = ed.copy(showErrors = true)) }; return }
        _state.update { it.copy(editor = ed.copy(saving = true, errors = emptyMap(), showErrors = true)) }
        viewModelScope.launch {
            val r = if (ed.editingId == null) repo.create(MyCelebrationRules.toRequest(ed.draft)) else repo.update(ed.editingId, MyCelebrationRules.toPatch(ed.draft))
            when (r) {
                is AppResult.Success -> {
                    messenger.success(if (ed.editingId == null) tr("Date saved") else tr("Date updated"))
                    _state.update { it.copy(editor = null) }
                    refresh()
                }
                is AppResult.Failure -> {
                    _state.update { s -> s.copy(editor = s.editor?.copy(saving = false, errors = MyCelebrationRules.serverErrors(r.error.fields))) }
                    messenger.error(tr("Could not save"), r.error.message)
                }
            }
        }
    }

    // ---- delete
    fun askDelete(e: MyCelebration) = _state.update { it.copy(deleting = e) }
    fun cancelDelete() = _state.update { if (it.deleteBusy) it else it.copy(deleting = null) }

    fun confirmDelete() {
        val e = _state.value.deleting ?: return
        if (_state.value.deleteBusy) return
        _state.update { it.copy(deleteBusy = true) }
        viewModelScope.launch {
            when (val r = repo.delete(e.id)) {
                is AppResult.Success -> {
                    _state.update { s -> s.copy(deleting = null, deleteBusy = false, load = s.load.dataOrNull?.let { Loadable.Content(it.filterNot { x -> x.id == e.id }) } ?: s.load) }
                    messenger.success(tr("{name} removed", "name" to e.name))
                }
                is AppResult.Failure -> {
                    _state.update { it.copy(deleteBusy = false) }
                    messenger.error(tr("Could not delete"), r.error.message)
                }
            }
        }
    }
}
