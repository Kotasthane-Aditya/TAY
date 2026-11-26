package co.tay.app.feature.admin.people

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import co.tay.app.core.common.AppMessenger
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.common.Loadable
import co.tay.app.core.common.dataOrNull
import co.tay.app.core.session.SessionManager
import co.tay.app.data.remote.dto.JoinRequestItem
import co.tay.app.data.remote.dto.UpdateInviteRequest
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.OrgInvite
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.RoleDef
import co.tay.app.domain.repository.AuthRepository
import co.tay.app.domain.repository.HierarchyRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.OrgRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import co.tay.app.core.i18n.tr

data class HierarchyData(
    val designations: List<Designation>,
    val roles: List<RoleDef>,
    val invite: OrgInvite?,
    val requests: List<JoinRequestItem>,
)

sealed interface HierarchyDialog {
    /** Add (editing == null; [parentId] = parent of the new post) or edit a post. */
    data class Post(val editing: Designation?, val parentId: String?, val draft: PostDraft, val errors: Map<String, String> = emptyMap(), val saving: Boolean = false) : HierarchyDialog
    data class Merge(val source: Designation, val targetId: String = "", val error: String? = null, val saving: Boolean = false) : HierarchyDialog
    data class Delete(val post: Designation, val saving: Boolean = false) : HierarchyDialog
    data class Approve(val request: JoinRequestItem, val draft: ApproveDraft, val errors: Map<String, String> = emptyMap(), val saving: Boolean = false) : HierarchyDialog
    data class Reject(val request: JoinRequestItem, val note: String = "", val saving: Boolean = false) : HierarchyDialog
    data class Regenerate(val saving: Boolean = false) : HierarchyDialog
}

data class HierarchyUiState(
    val load: Loadable<HierarchyData> = Loadable.Loading,
    val tabs: List<HierarchyTabKey> = emptyList(),
    val tab: HierarchyTabKey? = null,
    val dialog: HierarchyDialog? = null,
    /** Post currently being approved from the list (spinner on its button). */
    val busyPostId: String? = null,
    /** Which join-link setting is being saved. */
    val savingSetting: String? = null,
) {
    val data: HierarchyData? get() = load.dataOrNull
}

@HiltViewModel
class HierarchyViewModel @Inject constructor(
    private val hierarchy: HierarchyRepository,
    private val org: OrgRepository,
    private val lookup: LookupRepository,
    private val auth: AuthRepository,
    private val session: SessionManager,
    private val messenger: AppMessenger,
    tabHint: HierarchyTabHint,
) : ViewModel() {
    private val canPeople = session.currentUser?.can(Perm.EMPLOYEE_MANAGE) == true
    private val tabs = HierarchyTabs.visible(session.currentUser)
    private val _state = MutableStateFlow(HierarchyUiState(tabs = tabs, tab = HierarchyTabs.resolve(tabHint.consume(), tabs)))
    val state: StateFlow<HierarchyUiState> = _state.asStateFlow()

    val organization: StateFlow<Organization?> = session.organizationFlow
    val categories = lookup.categories
    val people = lookup.people

    init {
        viewModelScope.launch { lookup.load() }
        refresh()
    }

    fun selectTab(t: HierarchyTabKey) = _state.update { if (t in it.tabs) it.copy(tab = t) else it }

    fun refresh() {
        _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it, refreshing = true) } ?: Loadable.Loading) }
        viewModelScope.launch { fetch() }
    }

    private suspend fun fetch() {
        val result: AppResult<HierarchyData> = coroutineScope {
            val posts = async { hierarchy.designations() }
            val roles = async { org.roles() }
            val invite = async { if (canPeople) hierarchy.invite() else null }
            val requests = async { if (canPeople) hierarchy.joinRequests() else null }
            val p = posts.await(); val r = roles.await(); val i = invite.await(); val q = requests.await()
            when {
                p is AppResult.Failure -> p
                r is AppResult.Failure -> r
                i is AppResult.Failure -> i
                q is AppResult.Failure -> q
                else -> AppResult.Success(
                    HierarchyData(
                        (p as AppResult.Success).value, (r as AppResult.Success).value,
                        (i as? AppResult.Success)?.value, (q as? AppResult.Success)?.value.orEmpty(),
                    ),
                )
            }
        }
        when (result) {
            is AppResult.Success -> _state.update { it.copy(load = Loadable.Content(result.value)) }
            is AppResult.Failure -> {
                val hadData = _state.value.data != null
                _state.update { s -> s.copy(load = s.data?.let { Loadable.Content(it) } ?: Loadable.Failed(result.error)) }
                if (hadData) messenger.error(result.error)
            }
        }
    }

    private fun setDialog(d: HierarchyDialog?) = _state.update { it.copy(dialog = d) }
    fun dismissDialog() = setDialog(null)

    private inline fun <reified D : HierarchyDialog> updateDialog(f: (D) -> D) =
        _state.update { s -> (s.dialog as? D)?.let { s.copy(dialog = f(it)) } ?: s }

    /** Rename/merge can change the signed-in user's own post name. */
    private fun refreshMe() { viewModelScope.launch { auth.refreshProfile() } }

    // ------------------------------------------------------------------ posts

    fun openAddPost(parentId: String? = null) {
        val posts = _state.value.data?.designations.orEmpty()
        setDialog(HierarchyDialog.Post(null, parentId, PostRules.initialDraft(null, parentId, posts)))
    }

    fun openEditPost(post: Designation) {
        val posts = _state.value.data?.designations.orEmpty()
        setDialog(HierarchyDialog.Post(post, null, PostRules.initialDraft(post, null, posts)))
    }

    fun editPost(field: String? = null, f: (PostDraft) -> PostDraft) =
        updateDialog<HierarchyDialog.Post> { it.copy(draft = f(it.draft), errors = if (field != null) it.errors - field else it.errors) }

    fun savePost() {
        val d = _state.value.dialog as? HierarchyDialog.Post ?: return
        if (d.saving) return
        val posts = _state.value.data?.designations.orEmpty()
        val errors = PostRules.validate(d.draft, posts, d.editing?.id)
        if (errors.isNotEmpty()) { updateDialog<HierarchyDialog.Post> { it.copy(errors = errors) }; return }
        updateDialog<HierarchyDialog.Post> { it.copy(saving = true, errors = emptyMap()) }
        viewModelScope.launch {
            val editing = d.editing
            val result = if (editing != null) hierarchy.updateDesignation(editing.id, PostRules.updatePatch(d.draft)) else hierarchy.createDesignation(PostRules.createRequest(d.draft))
            when (result) {
                is AppResult.Success -> {
                    if (editing != null) { messenger.success(tr("Post updated")); refreshMe() } else messenger.success(tr("“{trim}” added", "trim" to d.draft.name.trim()))
                    setDialog(null)
                    fetch()
                }
                is AppResult.Failure -> {
                    updateDialog<HierarchyDialog.Post> { it.copy(saving = false, errors = result.error.fields) }
                    messenger.error(if (editing != null) tr("Could not save post") else tr("Could not add post"), result.error.message)
                }
            }
        }
    }

    fun approvePost(post: Designation) {
        if (_state.value.busyPostId != null) return
        _state.update { it.copy(busyPostId = post.id) }
        viewModelScope.launch {
            when (val r = hierarchy.updateDesignation(post.id, PostRules.approvePatch())) {
                is AppResult.Success -> { messenger.success(tr("“{name}” approved", "name" to post.name), tr("It now appears on the join page.")); fetch() }
                is AppResult.Failure -> messenger.error(tr("Could not approve post"), r.error.message)
            }
            _state.update { it.copy(busyPostId = null) }
        }
    }

    fun askDelete(post: Designation) = setDialog(HierarchyDialog.Delete(post))

    fun confirmDelete() {
        val d = _state.value.dialog as? HierarchyDialog.Delete ?: return
        if (d.saving) return
        updateDialog<HierarchyDialog.Delete> { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = hierarchy.deleteDesignation(d.post.id)) {
                is AppResult.Success -> { messenger.success(tr("“{name}” deleted", "name" to d.post.name)); setDialog(null); fetch() }
                is AppResult.Failure -> {
                    if (r.error.kind == ErrorKind.Duplicate || r.error.status == 409) {
                        // The post has members: offer to merge it instead (same as the web).
                        messenger.warning(tr("This post has members"), tr("Merge it into another post so its members keep a post."))
                        setDialog(HierarchyDialog.Merge(d.post))
                    } else {
                        setDialog(null)
                        messenger.error(tr("Could not delete post"), r.error.message)
                    }
                }
            }
        }
    }

    fun openMerge(post: Designation) = setDialog(HierarchyDialog.Merge(post))
    fun onMergeTarget(id: String) = updateDialog<HierarchyDialog.Merge> { it.copy(targetId = id, error = null) }

    fun confirmMerge() {
        val d = _state.value.dialog as? HierarchyDialog.Merge ?: return
        if (d.saving) return
        if (d.targetId.isEmpty()) { updateDialog<HierarchyDialog.Merge> { it.copy(error = tr("Pick the post to merge into")) }; return }
        val target = _state.value.data?.designations?.firstOrNull { it.id == d.targetId }
        updateDialog<HierarchyDialog.Merge> { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = hierarchy.mergeDesignation(d.source.id, d.targetId)) {
                is AppResult.Success -> {
                    messenger.success(tr("Merged “{name}” into “{orEmpty}”", "name" to d.source.name, "orEmpty" to target?.name.orEmpty()))
                    refreshMe()
                    setDialog(null)
                    fetch()
                }
                is AppResult.Failure -> updateDialog<HierarchyDialog.Merge> { it.copy(saving = false, error = r.error.fieldError("targetId") ?: r.error.message) }
            }
        }
    }

    // ------------------------------------------------------------------ join link

    /** Optimistic update of one join-link setting; reverts and reports when the server refuses. */
    fun updateInvite(request: UpdateInviteRequest, key: String, success: String) {
        val data = _state.value.data ?: return
        val before = data.invite ?: return
        if (_state.value.savingSetting != null) return
        val optimistic = before.copy(
            enabled = request.enabled ?: before.enabled,
            requiresApproval = request.requiresApproval ?: before.requiresApproval,
            allowNewDesignations = request.allowNewDesignations ?: before.allowNewDesignations,
            defaultAccessRoleId = request.defaultAccessRoleId ?: before.defaultAccessRoleId,
        )
        setInvite(optimistic, key)
        viewModelScope.launch {
            when (val r = hierarchy.updateInvite(request)) {
                is AppResult.Success -> { setInvite(r.value, null); messenger.success(success) }
                is AppResult.Failure -> { setInvite(before, null); messenger.error(tr("Could not update the join link"), r.error.message) }
            }
        }
    }

    private fun setInvite(invite: OrgInvite, saving: String?) = _state.update { s ->
        val d = s.data ?: return@update s
        s.copy(load = Loadable.Content(d.copy(invite = invite)), savingSetting = saving)
    }

    fun askRegenerate() = setDialog(HierarchyDialog.Regenerate())

    fun confirmRegenerate() {
        val d = _state.value.dialog as? HierarchyDialog.Regenerate ?: return
        if (d.saving) return
        updateDialog<HierarchyDialog.Regenerate> { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = hierarchy.regenerateInvite()) {
                is AppResult.Success -> { setInvite(r.value, null); setDialog(null); messenger.success(tr("New join link created"), tr("The old link no longer works.")) }
                is AppResult.Failure -> { setDialog(null); messenger.error(tr("Could not create a new link"), r.error.message) }
            }
        }
    }

    fun linkCopied(ok: Boolean) {
        if (ok) messenger.success(tr("Link copied"), tr("Paste it into an email or chat to share it."))
        else messenger.error(tr("Couldn’t copy automatically"), tr("Select the link and copy it manually."))
    }

    // ------------------------------------------------------------------ join requests

    fun openApprove(request: JoinRequestItem) {
        val d = _state.value.data ?: return
        setDialog(HierarchyDialog.Approve(request, JoinRequestRules.initial(request, d.designations, d.invite)))
    }

    fun editApprove(field: String? = null, f: (ApproveDraft) -> ApproveDraft) =
        updateDialog<HierarchyDialog.Approve> { it.copy(draft = f(it.draft), errors = if (field != null) it.errors - field else it.errors) }

    fun chooseApprovePost(postId: String) {
        val d = _state.value.data ?: return
        updateDialog<HierarchyDialog.Approve> { it.copy(draft = JoinRequestRules.choosePost(it.draft, postId, d.designations, d.invite), errors = it.errors - "designationId") }
    }

    fun chooseApproveRole(roleId: String) =
        updateDialog<HierarchyDialog.Approve> { it.copy(draft = it.draft.copy(accessRoleId = roleId, roleTouched = true), errors = it.errors - "accessRoleId") }

    fun approve() {
        val d = _state.value.dialog as? HierarchyDialog.Approve ?: return
        if (d.saving) return
        val errors = JoinRequestRules.validate(d.draft)
        if (errors.isNotEmpty()) { updateDialog<HierarchyDialog.Approve> { it.copy(errors = errors) }; return }
        updateDialog<HierarchyDialog.Approve> { it.copy(saving = true, errors = emptyMap()) }
        viewModelScope.launch {
            when (val r = hierarchy.decideJoinRequest(d.request.userId, JoinRequestRules.approveRequest(d.draft))) {
                is AppResult.Success -> {
                    val post = _state.value.data?.designations?.firstOrNull { it.id == d.draft.designationId }
                    messenger.success(tr("{name} approved", "name" to d.request.name), if (post != null) tr("They can now sign in as {post}.", "post" to post.name) else tr("They can now sign in."))
                    afterDecision()
                }
                is AppResult.Failure -> {
                    updateDialog<HierarchyDialog.Approve> { it.copy(saving = false, errors = r.error.fields) }
                    messenger.error(tr("Could not approve request"), r.error.message)
                }
            }
        }
    }

    fun openReject(request: JoinRequestItem) = setDialog(HierarchyDialog.Reject(request))
    fun onRejectNote(v: String) = updateDialog<HierarchyDialog.Reject> { it.copy(note = v) }

    fun reject() {
        val d = _state.value.dialog as? HierarchyDialog.Reject ?: return
        if (d.saving) return
        updateDialog<HierarchyDialog.Reject> { it.copy(saving = true) }
        viewModelScope.launch {
            when (val r = hierarchy.decideJoinRequest(d.request.userId, JoinRequestRules.rejectRequest(d.note))) {
                is AppResult.Success -> { messenger.success(tr("Request from {name} rejected", "name" to d.request.name)); afterDecision() }
                is AppResult.Failure -> {
                    updateDialog<HierarchyDialog.Reject> { it.copy(saving = false) }
                    messenger.error(tr("Could not reject request"), r.error.message)
                }
            }
        }
    }

    /** Refresh everything that shows people after a decision (pickers, badges). */
    private suspend fun afterDecision() {
        setDialog(null)
        fetch()
        lookup.load(true)
    }
}
