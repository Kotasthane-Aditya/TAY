package co.tay.app.feature.admin.people

import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.AppShapes
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.TayCheckboxRow
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.utilities.Format
import co.tay.app.data.remote.dto.UpdateInviteRequest
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DesignationStatus
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.OrgInvite
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.RoleDef
import com.composables.icons.lucide.Check
import com.composables.icons.lucide.Copy
import com.composables.icons.lucide.GitMerge
import com.composables.icons.lucide.Inbox
import com.composables.icons.lucide.Link2
import com.composables.icons.lucide.ListTree
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mail
import com.composables.icons.lucide.Network
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Phone
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.RefreshCcw
import com.composables.icons.lucide.Share2
import com.composables.icons.lucide.ShieldCheck
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.TriangleAlert
import com.composables.icons.lucide.UserX
import com.composables.icons.lucide.Users
import kotlinx.coroutines.launch

@Composable
fun HierarchyScreen(vm: HierarchyViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val org by vm.organization.collectAsStateWithLifecycle()
    val categories by vm.categories.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    HierarchyContent(state, org, categories, people, vm)
}

@Composable
fun HierarchyContent(
    state: HierarchyUiState,
    org: Organization?,
    categories: List<Category>,
    people: List<DirectoryEntry>,
    vm: HierarchyViewModel,
) {
    ScreenScaffold(title = "Hierarchy & join link") { padding ->
        ContentWidth(Modifier.padding(padding)) {
            Column(Modifier.fillMaxWidth()) {
                if (state.tabs.size > 1) {
                    val idx = state.tabs.indexOf(state.tab).coerceAtLeast(0)
                    PrimaryScrollableTabRow(
                        selectedTabIndex = idx, edgePadding = AppDimensions.gutter,
                        containerColor = TayTheme.colors.bg, contentColor = TayTheme.colors.brand, divider = { TayDivider() },
                    ) {
                        state.tabs.forEachIndexed { i, t ->
                            val count = if (t == HierarchyTabKey.Requests) state.data?.requests?.size else null
                            Tab(
                                selected = i == idx, onClick = { vm.selectTab(t) },
                                text = { Text(HierarchyTabs.label(t) + (count?.let { " ($it)" } ?: ""), maxLines = 2) },
                                selectedContentColor = TayTheme.colors.brandStrong, unselectedContentColor = TayTheme.colors.muted,
                            )
                        }
                    }
                }
                LoadableBox(state.load, vm::refresh, Modifier.weight(1f)) { data ->
                    when (state.tab) {
                        HierarchyTabKey.Hierarchy, null -> HierarchyTabContent(state, data, vm)
                        HierarchyTabKey.Link -> data.invite?.let { JoinLinkTabContent(state, it, data.roles, org, vm) }
                        HierarchyTabKey.Requests -> JoinRequestsTabContent(data, categories, vm)
                    }
                }
            }
        }
    }
    HierarchyDialogs(state, categories, people, vm)
}

// ====================================================================== Hierarchy tab

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HierarchyTabContent(state: HierarchyUiState, data: HierarchyData, vm: HierarchyViewModel) {
    val c = TayTheme.colors
    val designations = data.designations
    val rows = androidx.compose.runtime.remember(designations) { HierarchyTree.rows(designations) }
    val pending = designations.count { it.status == DesignationStatus.PendingReview }
    val people = designations.sumOf { it.memberCount }
    LazyColumn(
        contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 12.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "Define your organisation’s posts. ${designations.size} post${if (designations.size == 1) "" else "s"} · $people ${if (people == 1) "person" else "people"}",
                    style = MaterialTheme.typography.bodyMedium, color = c.muted,
                )
                TayButton("Add top-level post", { vm.openAddPost(null) }, leadingIcon = Lucide.Plus)
            }
        }
        if (pending > 0) item {
            InfoBanner(
                "$pending post${if (pending == 1) " was" else "s were"} added by people joining and ${if (pending == 1) "is" else "are"} waiting for review. Approve, rename, move or merge ${if (pending == 1) "it" else "them"}. Pending posts aren’t shown on the join page.",
                tone = Tone.Warning, icon = Lucide.ShieldCheck,
            )
        }
        if (designations.isEmpty()) item {
            TayCard {
                EmptyState(
                    "No posts yet",
                    body = "Start with the top post (for example CEO or Managing Director), then add the posts that report to it. Employees pick their post when they join.",
                    icon = Lucide.Network,
                    action = { TayButton("Add top-level post", { vm.openAddPost(null) }, leadingIcon = Lucide.Plus) },
                )
            }
        } else {
            itemsIndexed(rows, key = { _, r -> r.id }) { i, r ->
                PostRow(r, data, busy = state.busyPostId == r.id, first = i == 0, last = i == rows.lastIndex, vm = vm)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PostRow(r: FlatPost, data: HierarchyData, busy: Boolean, first: Boolean, last: Boolean, vm: HierarchyViewModel) {
    val c = TayTheme.colors
    val d = r.post
    val isPending = d.status == DesignationStatus.PendingReview
    val roleName = data.roles.firstOrNull { it.id == d.accessRoleId }?.name
    val shape = when {
        first && last -> AppShapes.card
        first -> androidx.compose.foundation.shape.RoundedCornerShape(topStart = 14.dp, topEnd = 14.dp)
        last -> androidx.compose.foundation.shape.RoundedCornerShape(bottomStart = 14.dp, bottomEnd = 14.dp)
        else -> androidx.compose.foundation.shape.RoundedCornerShape(0.dp)
    }
    Row(
        Modifier.fillMaxWidth().height(IntrinsicSize.Min).clip(shape)
            .background(if (isPending) c.warningSoft else c.surface)
            .border(androidx.compose.foundation.BorderStroke(1.dp, c.border), shape)
            .padding(horizontal = 12.dp),
    ) {
        TreeGuides(r.depth.coerceAtMost(8), r.continues, r.isLast)
        Column(Modifier.weight(1f).padding(start = 4.dp, top = 10.dp, bottom = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(d.name, style = MaterialTheme.typography.titleSmall, color = c.fg)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (isPending) TayBadge("Pending review", tone = Tone.Warning)
                TayBadge("Access role: ${roleName ?: "Default role"}", tone = if (roleName != null) Tone.Brand else Tone.Neutral, icon = Lucide.ShieldCheck)
                TayBadge("${d.memberCount} ${if (d.memberCount == 1) "member" else "members"}", icon = Lucide.Users)
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(0.dp), verticalArrangement = Arrangement.Center) {
                if (isPending) TayButton("Approve", { vm.approvePost(d) }, variant = ButtonVariant.Success, size = ButtonSize.Sm, loading = busy, leadingIcon = Lucide.Check, modifier = Modifier.padding(end = 4.dp))
                TayIconButton(Lucide.Plus, "Add a post under ${d.name}", { vm.openAddPost(d.id) })
                TayIconButton(Lucide.Pencil, "Edit ${d.name}", { vm.openEditPost(d) })
                TayIconButton(Lucide.GitMerge, "Merge ${d.name} into another post", { vm.openMerge(d) }, enabled = data.designations.size > 1)
                TayIconButton(Lucide.Trash2, "Delete ${d.name}", { vm.askDelete(d) }, tint = c.danger)
            }
        }
    }
}

// ====================================================================== Join link tab

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun JoinLinkTabContent(state: HierarchyUiState, invite: OrgInvite, roles: List<RoleDef>, org: Organization?, vm: HierarchyViewModel) {
    val c = TayTheme.colors
    val context = LocalContext.current
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val url = JoinLink.url(invite.token)
    val safeRoles = JoinLink.safeRoles(roles)
    val defaultRole = roles.firstOrNull { it.id == invite.defaultAccessRoleId }
    val saving = state.savingSetting
    LazyColumn(
        contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 12.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CardHeader("How the join link works")
                    listOf(
                        Triple(Lucide.Link2, "Share the link", "Send it by email or chat, print it, or read it out at a team meeting."),
                        Triple(Lucide.ListTree, "Employees join", "They create an account and pick their post from your hierarchy (or suggest a new one)."),
                        Triple(Lucide.ShieldCheck, "You approve", "Review each request and confirm their access role. Turn approval off to admit people directly."),
                    ).forEachIndexed { i, (icon, title, body) ->
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box(Modifier.size(28.dp).clip(androidx.compose.foundation.shape.CircleShape).background(c.brandSoftOpaque), contentAlignment = Alignment.Center) {
                                Text("${i + 1}", style = MaterialTheme.typography.labelLarge, color = c.brandStrong)
                            }
                            Column(Modifier.weight(1f)) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Icon(icon, null, Modifier.size(16.dp), tint = c.subtle)
                                    Text(title, style = MaterialTheme.typography.titleSmall, color = c.fg)
                                }
                                Text(body, style = MaterialTheme.typography.bodySmall, color = c.muted)
                            }
                        }
                    }
                }
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    CardHeader(
                        "Company join link", subtitle = "Anyone with this link can ask to join your organisation.",
                        action = { if (invite.enabled) TayBadge("Active", tone = Tone.Success) else TayBadge("Turned off", tone = Tone.Danger) },
                    )
                    SelectionContainer {
                        Text(
                            url, Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).border(androidx.compose.foundation.BorderStroke(1.dp, c.border), AppShapes.control).padding(12.dp),
                            style = MaterialTheme.typography.bodyMedium.copy(fontFamily = FontFamily.Monospace), color = c.fg,
                        )
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton("Copy", {
                            scope.launch {
                                val ok = runCatching { clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("Join link", url))) }.isSuccess
                                vm.linkCopied(ok)
                            }
                        }, leadingIcon = Lucide.Copy)
                        TayButton("Share", { shareLink(context, org, url) }, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Share2)
                    }
                    if (!invite.enabled) {
                        InfoBanner("The link is turned off. People who open it see an “invalid link” page.", tone = Tone.Danger, icon = Lucide.TriangleAlert)
                    }
                    Text(
                        "${JoinLink.usageLine(invite.uses)} · Created ${Format.date(invite.createdAt)}",
                        style = MaterialTheme.typography.bodySmall, color = c.subtle,
                    )
                }
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    CardHeader("Link settings", subtitle = "Changes apply immediately to the current link.")
                    TaySwitchRow(
                        invite.enabled, { v -> vm.updateInvite(UpdateInviteRequest(enabled = v), "enabled", if (v) "Join link turned on" else "Join link turned off") },
                        "Link enabled", description = "Turn off to stop new people joining. Pending requests stay in the queue.", enabled = saving == null,
                    )
                    TayDivider()
                    TaySwitchRow(
                        invite.requiresApproval, { v -> vm.updateInvite(UpdateInviteRequest(requiresApproval = v), "requiresApproval", if (v) "Approval required" else "Approval turned off") },
                        "Require approval", description = "New joiners wait in Join requests and get no access until you approve them.", enabled = saving == null,
                    )
                    if (!invite.requiresApproval) {
                        InfoBanner(
                            "Anyone with the link joins immediately with the ${defaultRole?.name ?: "default"} role and can see your organisation’s people and tasks assigned to them. Only share it with people you trust.",
                            tone = Tone.Warning, icon = Lucide.TriangleAlert,
                        )
                    }
                    TayDivider()
                    TaySwitchRow(
                        invite.allowNewDesignations, { v -> vm.updateInvite(UpdateInviteRequest(allowNewDesignations = v), "allowNewDesignations", if (v) "Joiners can suggest new posts" else "New posts turned off") },
                        "Allow new posts", description = "Let people add their post if it isn’t listed. New posts wait for your review before others can pick them.", enabled = saving == null,
                    )
                    TayDivider()
                    Box(Modifier.padding(top = 8.dp)) {
                        TayDropdown(
                            options = safeRoles.map { Option(it.id, it.name, hint = it.description) },
                            selected = invite.defaultAccessRoleId.takeIf { id -> safeRoles.any { it.id == id } },
                            onSelected = { id -> vm.updateInvite(UpdateInviteRequest(defaultAccessRoleId = id), "defaultAccessRoleId", "Default role updated") },
                            label = "Default access role", placeholder = "Select a role", enabled = saving == null,
                            hint = "Given to people admitted without approval, and pre-selected when you approve someone whose post has no mapped role. Roles with admin permissions aren’t offered.",
                        )
                    }
                }
            }
        }
        item {
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Create a new link", style = MaterialTheme.typography.titleSmall, color = c.fg)
                    Text("If the link was shared with the wrong people, replace it. The current link stops working straight away.", style = MaterialTheme.typography.bodySmall, color = c.muted)
                    TayButton("Regenerate link", vm::askRegenerate, variant = ButtonVariant.Outline, leadingIcon = Lucide.RefreshCcw)
                }
            }
        }
        item { Text("You can still add people directly from Employees.", style = MaterialTheme.typography.bodySmall, color = c.subtle) }
    }
}

private fun shareLink(context: Context, org: Organization?, url: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, JoinLink.shareSubject(org?.name))
        putExtra(Intent.EXTRA_TEXT, "${JoinLink.shareText(org?.name, org?.branding?.appName)} $url")
    }
    context.startActivity(Intent.createChooser(send, "Share join link").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

// ====================================================================== Join requests tab

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun JoinRequestsTabContent(data: HierarchyData, categories: List<Category>, vm: HierarchyViewModel) {
    val c = TayTheme.colors
    val requests = data.requests
    LazyColumn(
        contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 12.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (requests.isEmpty()) {
            item {
                TayCard {
                    EmptyState(
                        "No pending requests", body = "When someone joins with your company link, their request appears here for you to approve.", icon = Lucide.Inbox,
                        action = { TayButton("Share the join link", { vm.selectTab(HierarchyTabKey.Link) }, variant = ButtonVariant.Secondary) },
                    )
                }
            }
            return@LazyColumn
        }
        item {
            Text(
                "${requests.size} ${if (requests.size == 1) "person is" else "people are"} waiting to join. They can’t sign in until you approve them.",
                style = MaterialTheme.typography.bodyMedium, color = c.muted,
            )
        }
        items(requests.size, key = { requests[it].userId }) { i ->
            val r = requests[i]
            val path = HierarchyTree.ancestorNames(data.designations, r.designationId)
            val dept = categories.firstOrNull { it.id == r.departmentId }?.name
            TayCard {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Avatar(r.name, null, size = 40.dp)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(r.name, style = MaterialTheme.typography.titleSmall, color = c.fg)
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                Icon(Lucide.Mail, null, Modifier.size(12.dp), tint = c.subtle)
                                Text(r.email, style = MaterialTheme.typography.bodySmall, color = c.subtle)
                            }
                            r.phone?.let { phone ->
                                Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Lucide.Phone, null, Modifier.size(12.dp), tint = c.subtle)
                                    Text(phone, style = MaterialTheme.typography.bodySmall, color = c.subtle)
                                }
                            }
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                                Text("Post:", style = MaterialTheme.typography.bodySmall, color = c.muted)
                                TayBadge(r.designationName ?: "Not chosen", tone = if (r.designationPending) Tone.Warning else Tone.Brand)
                                if (r.designationPending) TayBadge("New post · pending review", tone = Tone.Warning)
                                dept?.let { TayBadge(it) }
                            }
                            if (path.isNotEmpty()) Text("Reports to ${HierarchyTree.pathLabel(path)}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                            Text("Requested ${Format.relative(r.requestedAt)}", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton("Approve", { vm.openApprove(r) }, Modifier.weight(1f), variant = ButtonVariant.Success, leadingIcon = Lucide.Check)
                        TayButton("Reject", { vm.openReject(r) }, Modifier.weight(1f), variant = ButtonVariant.Ghost, leadingIcon = Lucide.UserX)
                    }
                }
            }
        }
    }
}

// ====================================================================== dialogs

@Composable
private fun HierarchyDialogs(state: HierarchyUiState, categories: List<Category>, people: List<DirectoryEntry>, vm: HierarchyViewModel) {
    val data = state.data ?: return
    when (val d = state.dialog) {
        null -> Unit
        is HierarchyDialog.Post -> PostDialog(d, data, vm)
        is HierarchyDialog.Merge -> MergeDialog(d, data, vm)
        is HierarchyDialog.Delete -> ConfirmDialog(
            title = "Delete “${d.post.name}”?", message = PostRules.deleteBody(d.post, data.designations), confirmLabel = "Delete post",
            onConfirm = vm::confirmDelete, onDismiss = vm::dismissDialog, destructive = true, loading = d.saving,
        )
        is HierarchyDialog.Regenerate -> ConfirmDialog(
            title = "Regenerate the join link?",
            message = "The old link stops working immediately. Anyone who hasn’t joined yet will need the new link. Pending requests aren’t affected.",
            confirmLabel = "Regenerate", onConfirm = vm::confirmRegenerate, onDismiss = vm::dismissDialog, destructive = true, loading = d.saving,
        )
        is HierarchyDialog.Approve -> ApproveDialog(d, data, categories, people, vm)
        is HierarchyDialog.Reject -> TayDialog(
            title = "Reject ${d.request.name}?", onDismiss = vm::dismissDialog, confirmLabel = "Reject request", onConfirm = vm::reject, loading = d.saving,
            modifier = Modifier.padding(16.dp),
        ) {
            Text("They won’t get access to your organisation.", style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
            if (d.request.designationPending) {
                Text("The new post “${d.request.designationName}” they suggested is removed if nobody else holds it.", style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted)
            }
            TayTextField(d.note, vm::onRejectNote, label = "Note (optional)", placeholder = "e.g. Please use your company email address", singleLine = false, minLines = 2, maxLength = 500)
        }
    }
}

@Composable
private fun PostDialog(d: HierarchyDialog.Post, data: HierarchyData, vm: HierarchyViewModel) {
    val editing = d.editing
    val exclude = HierarchyTree.parentCandidates(data.designations, editing?.id)
    val parentName = data.designations.firstOrNull { it.id == d.parentId }?.name
    val title = when {
        editing != null -> "Edit “${editing.name}”"
        parentName != null -> "Add a post under $parentName"
        else -> "Add a top-level post"
    }
    TayDialog(
        title = title, onDismiss = vm::dismissDialog, confirmLabel = if (editing != null) "Save changes" else "Add post",
        onConfirm = vm::savePost, loading = d.saving, modifier = Modifier.padding(16.dp),
    ) {
        Text(
            if (editing != null) "${editing.memberCount} ${if (editing.memberCount == 1) "member" else "members"}"
            else "Posts describe positions (e.g. “HR Manager”). Access is controlled by the mapped role.",
            style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle,
        )
        TayTextField(d.draft.name, { v -> vm.editPost("name") { it.copy(name = v) } }, label = "Post name", required = true, placeholder = "e.g. HR Manager", error = d.errors["name"], maxLength = 80)
        TayPickerField(
            options = listOf(Option("", "None (top level)")) + HierarchyTree.indentedOptions(data.designations, exclude, HierarchyTree::pendingSuffix),
            selected = setOf(d.draft.parentId), onChange = { v -> vm.editPost("parentId") { it.copy(parentId = v.firstOrNull().orEmpty()) } },
            label = "Reports to", multi = false, error = d.errors["parentId"],
        )
        TayDropdown(
            options = listOf(Option("", "Organisation default")) + data.roles.map { Option(it.id, it.name) }, selected = d.draft.accessRoleId,
            onSelected = { v -> vm.editPost("accessRoleId") { it.copy(accessRoleId = v) } }, label = "Access role", error = d.errors["accessRoleId"],
            hint = "Pre-selected when you approve someone who joins with this post.",
        )
        TayTextField(
            d.draft.sortOrder, { v -> vm.editPost("sortOrder") { it.copy(sortOrder = v.filter(Char::isDigit)) } }, label = "Sort order",
            keyboardType = KeyboardType.Number, error = d.errors["sortOrder"], hint = "Lower numbers are listed first.", maxLength = 7,
        )
        if (editing?.status == DesignationStatus.PendingReview) {
            TayCheckboxRow(d.draft.approve, { v -> vm.editPost { it.copy(approve = v) } }, "Approve this post", description = "It will appear on the join page for other employees.")
        }
    }
}

@Composable
private fun MergeDialog(d: HierarchyDialog.Merge, data: HierarchyData, vm: HierarchyViewModel) {
    val c = TayTheme.colors
    val options = HierarchyTree.indentedOptions(data.designations, setOf(d.source.id), HierarchyTree::pendingSuffix)
    val target = data.designations.firstOrNull { it.id == d.targetId }
    val plan = PostRules.mergePlan(data.designations, d.source, d.targetId)
    TayDialog(
        title = "Merge “${d.source.name}” into…", onDismiss = vm::dismissDialog, confirmLabel = "Merge", onConfirm = vm::confirmMerge, loading = d.saving,
        modifier = Modifier.padding(16.dp),
    ) {
        Text("Use this to combine duplicates, e.g. a post someone added while joining.", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        TayPickerField(
            options = options, selected = setOf(d.targetId).filter { it.isNotEmpty() }.toSet(), onChange = { v -> vm.onMergeTarget(v.firstOrNull().orEmpty()) },
            label = "Merge into", required = true, multi = false, placeholder = "Select a post", error = d.error,
        )
        Column(Modifier.fillMaxWidth().clip(AppShapes.control).background(c.surface2).padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("• ${plan.members} ${if (plan.members == 1) "member moves" else "members move"} to ${target?.name ?: "the selected post"}.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
            if (plan.movedSubPosts > 0) Text("• ${plan.movedSubPosts} sub-post${if (plan.movedSubPosts == 1) "" else "s"} will report to ${plan.newParentName} instead.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
            Text("• “${d.source.name}” is then deleted.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
        }
    }
}

@Composable
private fun ApproveDialog(d: HierarchyDialog.Approve, data: HierarchyData, categories: List<Category>, people: List<DirectoryEntry>, vm: HierarchyViewModel) {
    val c = TayTheme.colors
    val f = d.draft
    val post = data.designations.firstOrNull { it.id == f.designationId }
    val role = data.roles.firstOrNull { it.id == f.accessRoleId }
    val departments = categories.filter { it.type == CategoryType.Department && it.active }
    val managers = people.filter { it.active }.sortedBy { it.name.lowercase() }
    TayDialog(
        title = "Approve ${d.request.name}", onDismiss = vm::dismissDialog, confirmLabel = "Approve and give access", onConfirm = vm::approve,
        loading = d.saving, modifier = Modifier.padding(16.dp),
    ) {
        Text(d.request.email, style = MaterialTheme.typography.bodySmall, color = c.subtle)
        DesignationPickerField(
            posts = data.designations, value = f.designationId, onChange = vm::chooseApprovePost, label = "Post", noneLabel = "No post", error = d.errors["designationId"],
            hint = if (post?.status == DesignationStatus.PendingReview) "Approving also approves the new post “${post.name}” and adds it to your hierarchy." else null,
        )
        TayDropdown(
            options = data.roles.map { Option(it.id, it.name) }, selected = f.accessRoleId.ifEmpty { null }, onSelected = vm::chooseApproveRole,
            label = "Access role", required = true, placeholder = "Select a role", error = d.errors["accessRoleId"],
            hint = JoinRequestRules.roleHint(f, data.designations, data.invite, role),
        )
        if (JoinLink.isAdminLike(role)) {
            Text("This role includes admin permissions (managing people, roles or the organisation).", style = MaterialTheme.typography.bodySmall, color = c.warning)
        }
        TayDropdown(
            options = listOf(Option("", "None")) + departments.map { Option(it.id, it.name) }, selected = f.departmentId,
            onSelected = { v -> vm.editApprove("departmentId") { it.copy(departmentId = v) } }, label = "Department", error = d.errors["departmentId"],
        )
        TayPickerField(
            options = listOf(Option("", "None")) + managers.map { Option(it.id, it.name, hint = it.email.takeIf { e -> e.isNotBlank() }) },
            selected = setOf(f.managerId), onChange = { v -> vm.editApprove("managerId") { it.copy(managerId = v.firstOrNull().orEmpty()) } },
            label = "Reporting manager", multi = false, error = d.errors["managerId"],
        )
    }
}

