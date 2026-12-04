package co.tay.app.feature.admin.people

import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.navigation.DeepLinks
import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.DecideJoinRequest
import co.tay.app.data.remote.dto.JoinRequestItem
import co.tay.app.data.remote.dto.UpsertDesignationRequest
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DesignationStatus
import co.tay.app.domain.model.OrgInvite
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.RoleDef
import kotlinx.serialization.json.JsonObject
import co.tay.app.core.i18n.tr

// Pure logic for the Hierarchy page (web lib/hierarchy.ts + HierarchyTab / JoinLinkTab / JoinRequestsTab).

/** One row of the flattened, depth-first designation tree. */
data class FlatPost(
    val post: Designation,
    /** Depth within the list (posts whose parent isn't in the list are roots). */
    val depth: Int,
    /** Ancestor names, top first. */
    val path: List<String>,
    val hasChildren: Boolean,
    /** Last child of its parent (for tree connectors). */
    val isLast: Boolean,
    /** For each depth level: does the ancestor line continue past this row? Index 0 is unused. */
    val continues: List<Boolean> = emptyList(),
) {
    val id: String get() = post.id
    val name: String get() = post.name
}

object HierarchyTree {
    /** Depth-first flattening: parents first, siblings by sortOrder then input order. Cycle-safe (cycle members become roots). */
    fun flatten(items: List<Designation>): List<FlatPost> {
        val ids = items.mapTo(HashSet()) { it.id }
        val index = items.withIndex().associate { it.value.id to it.index }
        val order = compareBy<Designation>({ it.sortOrder }, { index.getValue(it.id) })
        val children = HashMap<String?, MutableList<Designation>>()
        for (i in items) {
            val key = i.parentId?.takeIf { it in ids && it != i.id }
            children.getOrPut(key) { mutableListOf() }.add(i)
        }
        val out = ArrayList<FlatPost>()
        val seen = HashSet<String>()
        fun visit(node: Designation, depth: Int, path: List<String>, isLast: Boolean) {
            if (!seen.add(node.id)) return
            val kids = (children[node.id] ?: emptyList<Designation>()).filter { it.id !in seen }.sortedWith(order)
            out.add(FlatPost(node, depth, path, kids.isNotEmpty(), isLast))
            kids.forEachIndexed { n, k -> visit(k, depth + 1, path + node.name, n == kids.lastIndex) }
        }
        val roots = (children[null] ?: emptyList<Designation>()).sortedWith(order)
        roots.forEachIndexed { n, r -> visit(r, 0, emptyList(), n == roots.lastIndex) }
        // Anything left is part of a cycle: list it at the top level rather than dropping it.
        items.filter { it.id !in seen }.forEach { visit(it, 0, emptyList(), true) }
        return out
    }

    /** Adds, per row, whether the ancestor line at each depth continues past it (web `withGuides`). */
    fun withGuides(flat: List<FlatPost>): List<FlatPost> {
        val lastAt = ArrayList<Boolean>()
        return flat.map { p ->
            while (lastAt.size <= p.depth) lastAt.add(false)
            lastAt[p.depth] = p.isLast
            val continues = List(p.depth + 1) { k -> k > 0 && k < p.depth && !lastAt[k] }
            p.copy(continues = continues)
        }
    }

    fun rows(items: List<Designation>): List<FlatPost> = withGuides(flatten(items))

    /** How many posts sit directly under each post (only posts that have any appear in the map). [rows] is the full, unfolded list. */
    fun childCounts(rows: List<FlatPost>): Map<String, Int> {
        val parentAt = ArrayList<String>()
        val out = LinkedHashMap<String, Int>()
        for (r in rows) {
            while (parentAt.size > r.depth) parentAt.removeAt(parentAt.size - 1)
            if (r.depth > 0) parentAt.getOrNull(r.depth - 1)?.let { out[it] = (out[it] ?: 0) + 1 }
            parentAt.add(r.id)
        }
        return out
    }

    /** The rows to show when the posts in [collapsed] are folded: everything below a folded post is hidden, the post itself stays. */
    fun visible(rows: List<FlatPost>, collapsed: Set<String>): List<FlatPost> {
        if (collapsed.isEmpty()) return rows
        val out = ArrayList<FlatPost>(rows.size)
        var hideBelow: Int? = null
        for (r in rows) {
            val h = hideBelow
            if (h != null && r.depth > h) continue
            hideBelow = null
            out += r
            if (r.hasChildren && r.id in collapsed) hideBelow = r.depth
        }
        return out
    }

    /** Ids of every post below [id]. */
    fun descendantIds(items: List<Designation>, id: String): Set<String> {
        val out = LinkedHashSet<String>()
        fun walk(pid: String) {
            for (i in items) if (i.parentId == pid && out.add(i.id)) walk(i.id)
        }
        walk(id)
        return out
    }

    /** Ancestor names of a post, top first. */
    fun ancestorNames(items: List<Designation>, id: String?): List<String> {
        val names = ArrayList<String>()
        val seen = HashSet<String>()
        var cur: Designation? = items.firstOrNull { it.id == id }
        while (cur != null) {
            val parentId = cur.parentId ?: break
            if (!seen.add(parentId)) break
            val parent = items.firstOrNull { it.id == parentId } ?: break
            names.add(0, parent.name)
            cur = parent
        }
        return names
    }

    /** "Managing Director › Operations Manager". */
    fun pathLabel(path: List<String>) = path.joinToString(" › ")

    /**
     * Cycle prevention for re-parenting: a post cannot report to itself or to one of its own sub-posts
     * (the server answers 422 "A post cannot report to itself or one of its own sub-posts").
     */
    fun canReparent(items: List<Designation>, id: String, newParentId: String?): Boolean =
        newParentId.isNullOrEmpty() || (newParentId != id && newParentId !in descendantIds(items, id))

    /** Posts that may be chosen as "Reports to" while editing [editingId] (everything except itself and its sub-posts). */
    fun parentCandidates(items: List<Designation>, editingId: String?): Set<String> =
        if (editingId == null) emptySet() else descendantIds(items, editingId) + editingId

    private const val INDENT = " "

    /** Picker options indented by depth, in tree order. */
    fun indentedOptions(items: List<Designation>, exclude: Set<String> = emptySet(), suffix: (Designation) -> String = { "" }): List<Option<String>> =
        flatten(items).filter { it.id !in exclude }.map { p ->
            Option(p.id, "${INDENT.repeat(p.depth)}${if (p.depth > 0) "└ " else ""}${p.name}${suffix(p.post)}", hint = if (p.path.isNotEmpty()) pathLabel(p.path) else null)
        }

    fun pendingSuffix(p: Designation) = if (p.status == DesignationStatus.PendingReview) " " + tr("(pending)") else ""
}

object JoinLink {
    /** Roles with any of these can't be handed out automatically by the link. */
    val ADMIN_LIKE = listOf(Perm.EMPLOYEE_MANAGE, Perm.ROLE_MANAGE, Perm.ORG_MANAGE)

    /** The shareable join URL for a token (verified app link: also opens the app). */
    fun url(token: String) = "${DeepLinks.WEB_HOST}/join/$token"

    /** Accepts a full join URL, a path ("/join/abc123") or the bare code. */
    fun extractToken(input: String): String? {
        val s = input.trim()
        if (s.isEmpty()) return null
        Regex("/join/([A-Za-z0-9_-]+)").find(s)?.let { return it.groupValues[1] }
        return if (Regex("^[A-Za-z0-9_-]{4,}$").matches(s)) s else null
    }

    fun isAdminLike(role: RoleDef?) = role != null && role.permissions.any { it in ADMIN_LIKE }

    /** Roles that may be the default for joiners (no admin permissions). */
    fun safeRoles(roles: List<RoleDef>) = roles.filterNot { isAdminLike(it) }

    fun shareText(orgName: String?, appName: String?): String {
        val app = appName?.takeIf { it.isNotBlank() } ?: "tay.co.in"
        val org = orgName?.takeIf { it.isNotBlank() }
        return if (org != null) tr("Join {org} on {app}:", "org" to org, "app" to app) else tr("Join us on {app}:", "app" to app)
    }

    fun shareSubject(orgName: String?): String {
        val org = orgName?.takeIf { it.isNotBlank() }
        return if (org != null) tr("Join {org}", "org" to org) else tr("Join our workspace")
    }

    fun usageLine(uses: Int) = tr("{count, plural, one {Used # time} other {Used # times}}", "count" to uses)
}

// ---------------------------------------------------------------- post editor / merge

data class PostDraft(
    val name: String = "",
    val parentId: String = "",
    val accessRoleId: String = "",
    val sortOrder: String = "0",
    val approve: Boolean = false,
)

object PostRules {
    fun initialDraft(editing: Designation?, parentId: String?, designations: List<Designation>): PostDraft {
        if (editing != null) return PostDraft(editing.name, editing.parentId.orEmpty(), editing.accessRoleId.orEmpty(), editing.sortOrder.toString())
        val siblings = designations.filter { (it.parentId ?: "") == (parentId ?: "") }
        // New posts default to the access role their siblings use (e.g. another "Executive" post).
        val siblingRole = siblings.firstOrNull { !it.accessRoleId.isNullOrEmpty() }?.accessRoleId
        return PostDraft(parentId = parentId.orEmpty(), accessRoleId = siblingRole.orEmpty(), sortOrder = siblings.size.toString())
    }

    fun validate(d: PostDraft, designations: List<Designation>, editingId: String?): Map<String, String> {
        val e = linkedMapOf<String, String>()
        if (d.name.isBlank()) { e["name"] = tr("Name is required"); return e }
        val n = d.sortOrder.trim().toIntOrNull()
        if (n == null || n < 0) e["sortOrder"] = tr("Use 0 or a positive number")
        if (editingId != null && !HierarchyTree.canReparent(designations, editingId, d.parentId.ifEmpty { null })) {
            e["parentId"] = tr("A post cannot report to itself or one of its own sub-posts")
        }
        return e
    }

    fun createRequest(d: PostDraft) = UpsertDesignationRequest(
        name = d.name.trim(), parentId = d.parentId.ifEmpty { null }, accessRoleId = d.accessRoleId.ifEmpty { null }, sortOrder = d.sortOrder.trim().toInt(),
    )

    /** Explicit nulls so moving a post to the top level / clearing the mapped role really clears them. */
    fun updatePatch(d: PostDraft): JsonObject = patch {
        set("name", d.name.trim())
        set("parentId", d.parentId.ifEmpty { null })
        set("accessRoleId", d.accessRoleId.ifEmpty { null })
        set("sortOrder", d.sortOrder.trim().toInt())
        if (d.approve) set("status", "active")
    }

    fun approvePatch(): JsonObject = patch { set("status", "active") }

    /** What merging [source] into [targetId] does, for the confirmation summary. */
    data class MergePlan(val members: Int, val movedSubPosts: Int, val newParentName: String)

    fun mergePlan(designations: List<Designation>, source: Designation, targetId: String): MergePlan {
        val target = designations.firstOrNull { it.id == targetId }
        val subPosts = designations.count { it.parentId == source.id && it.id != targetId }
        // Merging into a post inside the same branch moves the sub-posts up instead (avoids a loop).
        val inBranch = targetId.isNotEmpty() && targetId in HierarchyTree.descendantIds(designations, source.id)
        val newParent = if (inBranch) designations.firstOrNull { it.id == source.parentId }?.name ?: tr("the top level") else target?.name ?: tr("the selected post")
        return MergePlan(source.memberCount, subPosts, newParent)
    }

    fun deleteBody(post: Designation, designations: List<Designation>): String =
        if (post.memberCount > 0)
            tr("{count, plural, one {# person holds this post, so it can’t be deleted. Merge it into another post instead.} other {# people hold this post, so it can’t be deleted. Merge it into another post instead.}}", "count" to post.memberCount)
        else tr("Sub-posts will move up to report to {parent}. This can’t be undone.", "parent" to (designations.firstOrNull { it.id == post.parentId }?.name ?: tr("the top level")))
}

// ---------------------------------------------------------------- join requests

data class ApproveDraft(
    val designationId: String = "",
    val accessRoleId: String = "",
    val roleTouched: Boolean = false,
    val managerId: String = "",
    val departmentId: String = "",
)

object JoinRequestRules {
    /** Role pre-selected for a post: the post's mapped role, else the link's default. */
    fun roleFor(postId: String?, designations: List<Designation>, invite: OrgInvite?): String =
        designations.firstOrNull { it.id == postId }?.accessRoleId?.takeIf { it.isNotEmpty() } ?: invite?.defaultAccessRoleId.orEmpty()

    fun initial(request: JoinRequestItem, designations: List<Designation>, invite: OrgInvite?) = ApproveDraft(
        designationId = request.designationId.orEmpty(),
        accessRoleId = roleFor(request.designationId, designations, invite),
        departmentId = request.departmentId.orEmpty(),
    )

    fun choosePost(d: ApproveDraft, postId: String, designations: List<Designation>, invite: OrgInvite?): ApproveDraft =
        d.copy(designationId = postId, accessRoleId = if (d.roleTouched) d.accessRoleId else roleFor(postId, designations, invite))

    fun validate(d: ApproveDraft): Map<String, String> = if (d.accessRoleId.isEmpty()) mapOf("accessRoleId" to tr("Pick an access role")) else emptyMap()

    fun approveRequest(d: ApproveDraft) = DecideJoinRequest(
        decision = "approve",
        accessRoleId = d.accessRoleId,
        designationId = d.designationId.ifEmpty { null },
        managerId = d.managerId.ifEmpty { null },
        departmentId = d.departmentId.ifEmpty { null },
    )

    fun rejectRequest(note: String) = DecideJoinRequest(decision = "reject", note = note.trim().ifEmpty { null })

    fun roleHint(d: ApproveDraft, designations: List<Designation>, invite: OrgInvite?, role: RoleDef?): String? {
        val post = designations.firstOrNull { it.id == d.designationId }
        return when {
            post != null && !post.accessRoleId.isNullOrEmpty() && d.accessRoleId == post.accessRoleId -> tr("Mapped from the “{name}” post.", "name" to post.name)
            d.accessRoleId.isNotEmpty() && d.accessRoleId == invite?.defaultAccessRoleId -> tr("The join link’s default role.")
            else -> role?.description
        }
    }
}

object HierarchyTabs {
    /** Tabs a user may open (web `TAB_PERMS`): hierarchy needs role.manage or employee.manage, the other two employee.manage. */
    fun visible(user: co.tay.app.domain.model.User?): List<HierarchyTabKey> {
        if (user == null) return emptyList()
        return listOfNotNull(
            if (user.canAny(Perm.ROLE_MANAGE, Perm.EMPLOYEE_MANAGE)) HierarchyTabKey.Hierarchy else null,
            if (user.can(Perm.EMPLOYEE_MANAGE)) HierarchyTabKey.Link else null,
            if (user.can(Perm.EMPLOYEE_MANAGE)) HierarchyTabKey.Requests else null,
        )
    }

    fun label(t: HierarchyTabKey) = when (t) { HierarchyTabKey.Hierarchy -> tr("Hierarchy"); HierarchyTabKey.Link -> tr("Join link"); HierarchyTabKey.Requests -> tr("Join requests") }

    /** The requested tab when allowed, else the first allowed one. */
    fun resolve(requested: HierarchyTabKey?, tabs: List<HierarchyTabKey>): HierarchyTabKey? = requested?.takeIf { it in tabs } ?: tabs.firstOrNull()
}
