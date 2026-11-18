package co.tay.app.feature.admin.people

import co.tay.app.data.remote.dto.CelebrationItem
import co.tay.app.data.remote.dto.CelebrationsResponse
import co.tay.app.data.remote.dto.JoinRequestItem
import co.tay.app.data.remote.dto.MissingDates
import co.tay.app.domain.model.*
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test
import java.time.LocalDate

class EmployeeRulesTest {
    private val today = LocalDate.of(2026, 11, 17)
    private fun user(id: String, name: String, role: SystemRole = SystemRole.Employee, active: Boolean = true, status: MembershipStatus? = null, roleId: String? = null) =
        User(id = id, name = name, email = "$id@x.com", role = role, active = active, membershipStatus = status, roleId = roleId)

    @Test fun emailValidation() {
        assertTrue(Validation.isEmail(" a@b.co "))
        assertFalse(Validation.isEmail("a@b"))
        assertFalse(Validation.isEmail("a b@c.com"))
        assertFalse(Validation.isEmail(""))
    }

    @Test fun statusAndSort() {
        val list = listOf(
            user("1", "Zed"), user("2", "Amy", active = false), user("3", "Bob", status = MembershipStatus.Pending),
            user("4", "Cat", status = MembershipStatus.Rejected), user("5", "Dan"),
        )
        val sorted = EmployeeRules.filter(list, "", null, null).map { it.id }
        assertEquals(listOf("3", "5", "1", "2", "4"), sorted)
        assertEquals(1, EmployeeRules.pendingCount(list))
    }

    @Test fun filters() {
        val list = listOf(user("1", "Alice", roleId = "r1"), user("2", "Bob", roleId = "r2", active = false))
        assertEquals(listOf("1"), EmployeeRules.filter(list, "ali", null, null).map { it.id })
        assertEquals(listOf("2"), EmployeeRules.filter(list, "", "r2", null).map { it.id })
        assertEquals(listOf("2"), EmployeeRules.filter(list, "", null, RowStatus.Inactive).map { it.id })
        assertEquals(listOf("2"), EmployeeRules.filter(list, "2@x", null, null).map { it.id })
    }

    @Test fun managerCandidates() {
        val list = listOf(user("1", "A", SystemRole.Admin), user("2", "B", SystemRole.Manager, active = false), user("3", "C", SystemRole.Employee), user("4", "D", SystemRole.Manager))
        assertEquals(listOf("4"), EmployeeRules.managerCandidates(list, "1").map { it.id })
    }

    @Test fun validation() {
        val ok = EmployeeForm(name = "A", email = "a@b.co", roleId = "r")
        assertTrue(EmployeeRules.validate(ok, true, today).isEmpty())
        val bad = EmployeeRules.validate(EmployeeForm(), true, today)
        assertEquals(setOf("name", "email", "roleId"), bad.keys)
        // edit does not need an email
        assertEquals(setOf("name", "roleId"), EmployeeRules.validate(EmployeeForm(), false, today).keys)
        assertTrue("dateOfBirth" in EmployeeRules.validate(ok.copy(dateOfBirth = today.plusDays(1)), true, today))
        assertTrue("dateOfBirth" in EmployeeRules.validate(ok.copy(dateOfBirth = today), true, today))
        assertTrue("joinedOn" in EmployeeRules.validate(ok.copy(joinedOn = today.plusDays(1)), true, today))
        val order = ok.copy(dateOfBirth = LocalDate.of(2000, 1, 1), joinedOn = LocalDate.of(2000, 1, 1))
        assertEquals("Joining date must be after the date of birth", EmployeeRules.validate(order, true, today)["joinedOn"])
    }

    @Test fun postChoicePreselectsMappedRoleOnlyWhenNotTouched() {
        val posts = listOf(Designation(id = "p", name = "HR", accessRoleId = "role-hr"))
        val f = EmployeeForm(roleId = "emp")
        assertEquals("role-hr", EmployeeRules.roleAfterPostChoice(f, posts, "p", isNew = true, roleTouched = false).roleId)
        assertEquals("emp", EmployeeRules.roleAfterPostChoice(f, posts, "p", isNew = true, roleTouched = true).roleId)
        assertEquals("emp", EmployeeRules.roleAfterPostChoice(f, posts, "p", isNew = false, roleTouched = false).roleId)
    }

    @Test fun updatePatchSendsExplicitNulls() {
        val p = EmployeeRules.updatePatch(EmployeeForm(name = " A ", roleId = "r"))
        assertEquals(JsonPrimitive("A"), p["name"])
        for (k in listOf("phone", "designationId", "departmentId", "managerId", "dateOfBirth", "joinedOn")) assertEquals("$k", JsonNull, p[k])
        val q = EmployeeRules.updatePatch(EmployeeForm(name = "A", roleId = "r", managerId = "m", dateOfBirth = LocalDate.of(1990, 5, 4)))
        assertEquals(JsonPrimitive("m"), q["managerId"])
        assertEquals(JsonPrimitive("1990-05-04"), q["dateOfBirth"])
    }

    @Test fun inviteRequestOmitsBlanks() {
        val r = EmployeeRules.inviteRequest(EmployeeForm(name = " A ", email = " a@b.co ", roleId = "r", phone = " "))
        assertEquals("A", r.name); assertEquals("a@b.co", r.email); assertNull(r.phone); assertNull(r.managerId); assertNull(r.joinedOn)
    }

    @Test fun datesPatchOnlyFilledFields() {
        assertTrue(EmployeeRules.datesPatch(null, null).isEmpty())
        assertEquals(setOf("joinedOn"), EmployeeRules.datesPatch(null, today).keys)
    }
}

class TeamAndRoleRulesTest {
    @Test fun teamValidation() {
        assertTrue(TeamRules.validate("  ").containsKey("name"))
        assertTrue(TeamRules.validate("Ops").isEmpty())
        assertEquals(listOf("a", "b"), TeamRules.request(" Ops ", listOf("a", "b", "a")).memberIds)
        assertEquals("1 member", TeamRules.memberLabel(1))
        assertEquals("2 members", TeamRules.memberLabel(2))
    }

    @Test fun roleValidationAndToggles() {
        assertEquals(setOf("name", "permissions"), RoleRules.validate(RoleDraft()).keys)
        var d = RoleRules.NEW_DRAFT.copy(name = "Lead")
        assertTrue(RoleRules.validate(d).isEmpty())
        d = RoleRules.toggle(d, Perm.TASK_ASSIGN)
        assertTrue(Perm.TASK_ASSIGN in d.permissions)
        d = RoleRules.toggle(d, Perm.TASK_ASSIGN)
        assertFalse(Perm.TASK_ASSIGN in d.permissions)
        val g = RoleRules.GROUPS.first { it.title == "Tasks" }
        d = RoleRules.toggleGroup(d, g.keys, true)
        assertTrue(RoleRules.groupAllOn(d, g))
        d = RoleRules.toggleGroup(d, g.keys, false)
        assertTrue(d.permissions.isEmpty())
    }

    @Test fun everyPermissionIsInAGroupWithHumanLabel() {
        val keys = RoleRules.GROUPS.flatMap { it.keys }
        assertEquals(Perm.ALL.toSet(), keys.toSet())
        RoleRules.GROUPS.flatMap { it.perms }.forEach { assertNotEquals(it.key, it.label) }
    }

    @Test fun lockedDirtyAndPatch() {
        val admin = RoleDef("a", name = "Administrator", baseRole = SystemRole.Admin, system = true, permissions = Perm.ALL)
        val custom = RoleDef("c", name = "Lead", baseRole = SystemRole.Manager, permissions = listOf(Perm.TASK_CREATE))
        assertTrue(RoleRules.isLocked(admin))
        assertFalse(RoleRules.isLocked(custom))
        assertFalse(RoleRules.isLocked(RoleDef("m", name = "Employee", system = true, baseRole = SystemRole.Employee)))
        val d = RoleRules.toDraft(custom)
        assertFalse(RoleRules.isDirty(custom, d))
        assertTrue(RoleRules.isDirty(custom, d.copy(description = "x")))
        val p = RoleRules.updatePatch(d)
        assertEquals(JsonNull, p["description"])
        assertEquals(JsonPrimitive("manager"), p["baseRole"])
        assertTrue(RoleRules.deleteBody(3).contains("3 people still have"))
        assertTrue(RoleRules.deleteBody(0).contains("removed permanently"))
    }
}

class HierarchyTreeTest {
    private fun d(id: String, parent: String? = null, sort: Int = 0, name: String = id) = Designation(id = id, name = name, parentId = parent, sortOrder = sort)
    private val posts = listOf(d("ceo"), d("cto", "ceo", 1), d("cfo", "ceo", 0), d("dev", "cto"), d("qa", "cto", 1))

    @Test fun flattenOrdersDepthFirstBySortOrder() {
        val flat = HierarchyTree.flatten(posts)
        assertEquals(listOf("ceo", "cfo", "cto", "dev", "qa"), flat.map { it.id })
        assertEquals(listOf(0, 1, 1, 2, 2), flat.map { it.depth })
        assertEquals(listOf("ceo", "cto"), flat.first { it.id == "qa" }.path)
        assertTrue(flat.first { it.id == "cto" }.hasChildren)
        assertTrue(flat.first { it.id == "cto" }.isLast)
        assertFalse(flat.first { it.id == "cfo" }.isLast)
    }

    @Test fun guidesContinueWhileAncestorHasLaterSiblings() {
        val rows = HierarchyTree.rows(posts)
        val dev = rows.first { it.id == "dev" }
        // cto is last under ceo, so no vertical line is drawn at depth 1 next to dev
        assertEquals(listOf(false, false, false), dev.continues)
        val more = HierarchyTree.rows(listOf(d("a"), d("b", "a", 0), d("c", "a", 1), d("x", "b")))
        assertTrue(more.first { it.id == "x" }.continues[1])
    }

    @Test fun cyclesAndOrphansAreListedNotDropped() {
        val flat = HierarchyTree.flatten(listOf(d("a", "b"), d("b", "a"), d("o", "missing")))
        assertEquals(setOf("a", "b", "o"), flat.map { it.id }.toSet())
        assertEquals(3, flat.size)
    }

    @Test fun descendantsAndCyclePrevention() {
        assertEquals(setOf("cto", "cfo", "dev", "qa"), HierarchyTree.descendantIds(posts, "ceo"))
        assertEquals(setOf("dev", "qa"), HierarchyTree.descendantIds(posts, "cto"))
        assertFalse(HierarchyTree.canReparent(posts, "cto", "cto"))
        assertFalse(HierarchyTree.canReparent(posts, "cto", "dev"))
        assertTrue(HierarchyTree.canReparent(posts, "dev", "cfo"))
        assertTrue(HierarchyTree.canReparent(posts, "dev", null))
        assertTrue(HierarchyTree.canReparent(posts, "dev", ""))
        assertEquals(setOf("cto", "dev", "qa"), HierarchyTree.parentCandidates(posts, "cto"))
    }

    @Test fun ancestorsAndOptions() {
        assertEquals(listOf("ceo", "cto"), HierarchyTree.ancestorNames(posts, "dev"))
        assertEquals("ceo › cto", HierarchyTree.pathLabel(listOf("ceo", "cto")))
        val opts = HierarchyTree.indentedOptions(posts, setOf("cto", "dev", "qa"))
        assertEquals(listOf("ceo", "cfo"), opts.map { it.value })
        assertTrue(opts[1].label.contains("└ cfo"))
    }

    @Test fun postDraftValidationAndPayload() {
        assertEquals(setOf("name"), PostRules.validate(PostDraft(), posts, null).keys)
        assertEquals(setOf("sortOrder"), PostRules.validate(PostDraft(name = "X", sortOrder = ""), posts, null).keys)
        // re-parenting cto under its own sub-post is refused client side
        assertEquals(setOf("parentId"), PostRules.validate(PostDraft(name = "cto", parentId = "dev"), posts, "cto").keys)
        assertTrue(PostRules.validate(PostDraft(name = "cto", parentId = "cfo"), posts, "cto").isEmpty())
        val p = PostRules.updatePatch(PostDraft(name = " X ", parentId = "", accessRoleId = "", sortOrder = "2", approve = true))
        assertEquals(JsonNull, p["parentId"]); assertEquals(JsonNull, p["accessRoleId"])
        assertEquals(JsonPrimitive("active"), p["status"])
        assertEquals(JsonPrimitive("X"), p["name"])
    }

    @Test fun newPostDefaultsFromSiblings() {
        val list = listOf(d("ceo"), Designation(id = "m1", name = "M1", parentId = "ceo", accessRoleId = "role-m"))
        val draft = PostRules.initialDraft(null, "ceo", list)
        assertEquals("role-m", draft.accessRoleId); assertEquals("1", draft.sortOrder); assertEquals("ceo", draft.parentId)
    }

    @Test fun mergePlan() {
        val src = posts.first { it.id == "cto" }.copy(memberCount = 4)
        val plan = PostRules.mergePlan(posts, src, "cfo")
        assertEquals(4, plan.members); assertEquals(2, plan.movedSubPosts); assertEquals("cfo", plan.newParentName)
        // merging into a descendant moves sub-posts up to the source's parent
        assertEquals("ceo", PostRules.mergePlan(posts, src, "dev").newParentName)
    }
}

class JoinLinkAndRequestsTest {
    @Test fun urlAndToken() {
        assertEquals("https://tay.co.in/join/abc123", JoinLink.url("abc123"))
        assertEquals("abc123", JoinLink.extractToken("https://tay.co.in/join/abc123"))
        assertEquals("abc_1-2", JoinLink.extractToken("/join/abc_1-2?x=1"))
        assertEquals("abcd", JoinLink.extractToken(" abcd "))
        assertNull(JoinLink.extractToken("ab"))
        assertNull(JoinLink.extractToken(""))
        assertEquals("Used 1 time", JoinLink.usageLine(1)); assertEquals("Used 0 times", JoinLink.usageLine(0))
        assertTrue(JoinLink.shareText("Acme", "Acme App").startsWith("Join Acme on Acme App"))
        assertEquals("Join our workspace", JoinLink.shareSubject(null))
    }

    @Test fun safeRolesExcludeAdminLike() {
        val roles = listOf(
            RoleDef("1", name = "Admin", permissions = listOf(Perm.ORG_MANAGE)),
            RoleDef("2", name = "Emp", permissions = listOf(Perm.TASK_CREATE)),
            RoleDef("3", name = "HR", permissions = listOf(Perm.EMPLOYEE_MANAGE)),
        )
        assertEquals(listOf("2"), JoinLink.safeRoles(roles).map { it.id })
    }

    @Test fun approveDraftRoleFollowsPostUntilTouched() {
        val posts = listOf(Designation(id = "p1", name = "P1", accessRoleId = "r1"), Designation(id = "p2", name = "P2"))
        val invite = OrgInvite(token = "t", defaultAccessRoleId = "def")
        val req = JoinRequestItem(userId = "u", name = "U", designationId = "p1")
        var d = JoinRequestRules.initial(req, posts, invite)
        assertEquals("r1", d.accessRoleId)
        d = JoinRequestRules.choosePost(d, "p2", posts, invite)
        assertEquals("def", d.accessRoleId)
        d = JoinRequestRules.choosePost(d.copy(accessRoleId = "mine", roleTouched = true), "p1", posts, invite)
        assertEquals("mine", d.accessRoleId)
        assertEquals("Mapped from the “P1” post.", JoinRequestRules.roleHint(ApproveDraft(designationId = "p1", accessRoleId = "r1"), posts, invite, null))
    }

    @Test fun decisionPayloads() {
        assertTrue(JoinRequestRules.validate(ApproveDraft()).containsKey("accessRoleId"))
        val a = JoinRequestRules.approveRequest(ApproveDraft(designationId = "p", accessRoleId = "r", managerId = "", departmentId = "d"))
        assertEquals("approve", a.decision); assertEquals("r", a.accessRoleId); assertNull(a.managerId); assertEquals("d", a.departmentId)
        val r = JoinRequestRules.rejectRequest("  ")
        assertEquals("reject", r.decision); assertNull(r.note)
        assertEquals("why", JoinRequestRules.rejectRequest(" why ").note)
    }

    @Test fun tabsFollowPermissions() {
        fun u(vararg p: String) = User(id = "1", name = "n", email = "e", permissions = p.toList())
        assertEquals(listOf(HierarchyTabKey.Hierarchy), HierarchyTabs.visible(u(Perm.ROLE_MANAGE)))
        assertEquals(HierarchyTabKey.entries, HierarchyTabs.visible(u(Perm.EMPLOYEE_MANAGE)))
        assertTrue(HierarchyTabs.visible(u()).isEmpty())
        assertEquals(HierarchyTabKey.Hierarchy, HierarchyTabs.resolve(HierarchyTabKey.Requests, listOf(HierarchyTabKey.Hierarchy)))
        assertEquals(HierarchyTabKey.Requests, HierarchyTabs.resolve(HierarchyTabKey.Requests, HierarchyTabKey.entries))
    }
}

class CelebrationRulesTest {
    private fun item(id: String, days: Int, name: String = id, years: Int? = null) = CelebrationItem(userId = id, name = name, daysAway = days, date = "2026-11-20", years = years)

    @Test fun labels() {
        assertEquals("Today", CelebrationRules.whenLabel(0)); assertEquals("Tomorrow", CelebrationRules.whenLabel(1)); assertEquals("In 5 days", CelebrationRules.whenLabel(5))
        assertEquals("1 year at Acme", CelebrationRules.occasion(CelebrationKind.Anniversary, item("a", 0, years = 1), "Acme"))
        assertEquals("3 years at the company", CelebrationRules.occasion(CelebrationKind.Anniversary, item("a", 0, years = 3), null))
        assertEquals("Birthday", CelebrationRules.occasion(CelebrationKind.Birthday, item("a", 0), "Acme"))
        assertFalse(CelebrationRules.dayMonth("2026-11-20", java.util.Locale.ENGLISH).contains("2026"))
        assertEquals("Fri, 20 Nov", CelebrationRules.dayMonth("2026-11-20", java.util.Locale.ENGLISH))
    }

    @Test fun groupingAndWidget() {
        val r = CelebrationsResponse(
            birthdays = listOf(item("b0", 0), item("b3", 3), item("b9", 9)),
            anniversaries = listOf(item("a0", 0, years = 2), item("a6", 6, years = 1), item("a1", 1, "Aaron", 4)),
        )
        assertEquals(listOf("b0", "a0"), CelebrationRules.todays(r).map { it.item.userId })
        assertEquals(listOf("b3"), CelebrationRules.thisWeek(r.birthdays).map { it.userId })
        assertEquals(listOf("b9"), CelebrationRules.later(r.birthdays).map { it.userId })
        val w = CelebrationRules.widgetItems(r, 4).map { it.item.userId }
        assertEquals(listOf("a0", "b0", "a1", "b3"), w)
    }

    @Test fun missingSummary() {
        val r = CelebrationsResponse(missing = MissingDates(dateOfBirth = 2, joinedOn = 1))
        assertEquals(3, CelebrationRules.missingTotal(r))
        assertEquals("2 employees have no date of birth and 1 has no joining date — add them so nobody is missed.", CelebrationRules.missingMessage(r))
        assertEquals("1 employee has no date of birth — add them so nobody is missed.", CelebrationRules.missingMessage(CelebrationsResponse(missing = MissingDates(1, 0))))
    }

    @Test fun mailtoIsEncoded() {
        val m = CelebrationRules.wishesMailto(CelebrationKind.Birthday, item("a", 0, "Ann Lee"), "ann@x.com", "Acme")
        assertTrue(m.startsWith("mailto:ann%40x.com?subject=Happy%20birthday%2C%20Ann%21&body="))
        assertFalse(m.contains(" "))
    }

    @Test fun missingDatesAndValidation() {
        val today = LocalDate.of(2026, 11, 17)
        val users = listOf(
            User(id = "1", name = "B", email = "", dateOfBirth = "1990-01-01", joinedOn = "2020-01-01"),
            User(id = "2", name = "A", email = "", dateOfBirth = null),
            User(id = "3", name = "C", email = "", active = false),
            User(id = "4", name = "D", email = "", membershipStatus = MembershipStatus.Pending),
        )
        assertEquals(listOf("2"), CelebrationRules.missingDates(users).map { it.id })
        assertTrue(CelebrationRules.validateDates(today, null, today).containsKey("dateOfBirth"))
        assertTrue(CelebrationRules.validateDates(null, today.plusDays(1), today).containsKey("joinedOn"))
        assertTrue(CelebrationRules.validateDates(LocalDate.of(1990, 1, 1), LocalDate.of(2020, 1, 1), today).isEmpty())
    }
}
