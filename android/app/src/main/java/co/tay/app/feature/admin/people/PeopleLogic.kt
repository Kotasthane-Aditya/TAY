package co.tay.app.feature.admin.people

import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.InviteEmployeeRequest
import co.tay.app.data.remote.dto.UpsertRoleRequest
import co.tay.app.data.remote.dto.UpsertTeamRequest
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.MembershipStatus
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.RoleDef
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.Team
import co.tay.app.domain.model.User
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate

// Pure, unit-tested rules for the people screens (employees, teams, roles). Mirrors web EmployeesPage / TeamsPage / RolesPage.

object Validation {
    /** web `EMAIL_RE` (shared.tsx). */
    val EMAIL_RE = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
    fun isEmail(s: String) = EMAIL_RE.matches(s.trim())
}

/** Wire value of a base role. */
val SystemRole.wire: String
    get() = when (this) {
        SystemRole.Individual -> "individual"
        SystemRole.Admin -> "admin"
        SystemRole.Manager -> "manager"
        SystemRole.Employee -> "employee"
    }

fun SystemRole.displayName(): String = when (this) {
    SystemRole.Admin -> "Admin"
    SystemRole.Manager -> "Manager"
    SystemRole.Employee -> "Employee"
    SystemRole.Individual -> "Individual"
}

// ---------------------------------------------------------------- employees

enum class RowStatus(val label: String) {
    Pending("Pending approval"), Active("Active"), Inactive("Deactivated"), Rejected("Request declined"),
}

data class EmployeeForm(
    val name: String = "",
    val email: String = "",
    val phone: String = "",
    val roleId: String = "",
    val departmentId: String = "",
    val managerId: String = "",
    val designationId: String = "",
    val dateOfBirth: LocalDate? = null,
    val joinedOn: LocalDate? = null,
)

object EmployeeRules {
    /** Join-link members awaiting approval (or rejected) are shown separately from active/deactivated people. */
    fun statusOf(u: User): RowStatus = when {
        u.membershipStatus == MembershipStatus.Pending -> RowStatus.Pending
        u.membershipStatus == MembershipStatus.Rejected -> RowStatus.Rejected
        u.active -> RowStatus.Active
        else -> RowStatus.Inactive
    }

    private val order = mapOf(RowStatus.Pending to 0, RowStatus.Active to 1, RowStatus.Inactive to 2, RowStatus.Rejected to 3)

    /** Search by name/email, filter by role and status, then sort pending first, then by name (web `list` memo). */
    fun filter(employees: List<User>, query: String, roleId: String?, status: RowStatus?): List<User> {
        val s = query.trim().lowercase()
        return employees
            .filter { s.isEmpty() || it.name.lowercase().contains(s) || it.email.lowercase().contains(s) }
            .filter { roleId.isNullOrEmpty() || it.roleId == roleId }
            .filter { status == null || statusOf(it) == status }
            .sortedWith(compareBy<User>({ order.getValue(statusOf(it)) }, { it.name.lowercase() }))
    }

    fun pendingCount(employees: List<User>) = employees.count { it.membershipStatus == MembershipStatus.Pending }

    /** Managers are active admins/managers other than the person being edited. */
    fun managerCandidates(employees: List<User>, editingId: String?): List<User> =
        employees.filter { it.active && (it.role == SystemRole.Admin || it.role == SystemRole.Manager) && it.id != editingId && it.membershipStatus != MembershipStatus.Pending }

    fun defaultRoleId(roles: List<RoleDef>): String = roles.firstOrNull { it.baseRole == SystemRole.Employee && it.system }?.id ?: ""

    fun newForm(roles: List<RoleDef>) = EmployeeForm(roleId = defaultRoleId(roles))

    fun formFor(u: User) = EmployeeForm(
        name = u.name, email = u.email, phone = u.phone.orEmpty(), roleId = u.roleId.orEmpty(), departmentId = u.departmentId.orEmpty(),
        managerId = u.managerId.orEmpty(), designationId = u.designationId.orEmpty(),
        dateOfBirth = u.dateOfBirth?.let(::parseYmd), joinedOn = u.joinedOn?.let(::parseYmd),
    )

    /** New employees get the post's mapped access role unless a role was picked by hand. */
    fun roleAfterPostChoice(form: EmployeeForm, designations: List<Designation>, postId: String, isNew: Boolean, roleTouched: Boolean): EmployeeForm {
        val mapped = designations.firstOrNull { it.id == postId }?.accessRoleId
        val role = if (isNew && !mapped.isNullOrEmpty() && !roleTouched) mapped else form.roleId
        return form.copy(designationId = postId, roleId = role)
    }

    fun validate(f: EmployeeForm, isNew: Boolean, today: LocalDate): Map<String, String> {
        val e = linkedMapOf<String, String>()
        if (f.name.isBlank()) e["name"] = "Name is required"
        if (isNew && !Validation.isEmail(f.email)) e["email"] = "Enter a valid email"
        if (f.roleId.isEmpty()) e["roleId"] = "Pick a role"
        val dob = f.dateOfBirth
        val joined = f.joinedOn
        if (dob != null && dob.isAfter(today)) e["dateOfBirth"] = "Date of birth can’t be in the future"
        else if (dob != null && dob == today) e["dateOfBirth"] = "Date of birth must be in the past"
        if (joined != null && joined.isAfter(today)) e["joinedOn"] = "Joining date can’t be in the future"
        else if (joined != null && dob != null && !joined.isAfter(dob)) e["joinedOn"] = "Joining date must be after the date of birth"
        return e
    }

    fun inviteRequest(f: EmployeeForm) = InviteEmployeeRequest(
        name = f.name.trim(),
        email = f.email.trim(),
        phone = f.phone.trim().ifEmpty { null },
        roleId = f.roleId,
        designationId = f.designationId.ifEmpty { null },
        dateOfBirth = f.dateOfBirth?.toString(),
        joinedOn = f.joinedOn?.toString(),
        departmentId = f.departmentId.ifEmpty { null },
        managerId = f.managerId.ifEmpty { null },
    )

    /** Edit = PATCH with explicit nulls so clearing DOB / joining date / manager / post / department really clears them. */
    fun updatePatch(f: EmployeeForm): JsonObject = patch {
        set("name", f.name.trim())
        set("phone", f.phone.trim().ifEmpty { null })
        set("roleId", f.roleId)
        set("designationId", f.designationId.ifEmpty { null })
        set("departmentId", f.departmentId.ifEmpty { null })
        set("managerId", f.managerId.ifEmpty { null })
        set("dateOfBirth", f.dateOfBirth?.toString())
        set("joinedOn", f.joinedOn?.toString())
    }

    /** Filling in only the missing dates from the celebrations screen: untouched fields are left out of the body. */
    fun datesPatch(dateOfBirth: LocalDate?, joinedOn: LocalDate?): JsonObject = patch {
        if (dateOfBirth != null) set("dateOfBirth", dateOfBirth.toString())
        if (joinedOn != null) set("joinedOn", joinedOn.toString())
    }

    fun activePatch(active: Boolean): JsonObject = patch { set("active", active) }
}

fun parseYmd(s: String): LocalDate? = runCatching { LocalDate.parse(s.take(10)) }.getOrNull()

// ---------------------------------------------------------------- teams

object TeamRules {
    fun validate(name: String): Map<String, String> = if (name.isBlank()) mapOf("name" to "Name is required") else emptyMap()
    fun request(name: String, memberIds: Collection<String>) = UpsertTeamRequest(name.trim(), memberIds.distinct())
    fun updatePatch(name: String, memberIds: Collection<String>): JsonObject = patch {
        set("name", name.trim())
        setStrings("memberIds", memberIds.distinct())
    }
    fun memberLabel(count: Int) = "$count member${if (count == 1) "" else "s"}"
}

// ---------------------------------------------------------------- roles

data class PermItem(val key: String, val description: String) { val label: String get() = Perm.label(key) }
data class PermGroup(val title: String, val perms: List<PermItem>) { val keys: List<String> get() = perms.map { it.key } }

data class RoleDraft(
    val name: String = "",
    val description: String = "",
    val baseRole: SystemRole = SystemRole.Employee,
    val permissions: Set<String> = emptySet(),
)

object RoleRules {
    /** Grouped like web RolesPage. The label of every permission is `Perm.label`. */
    val GROUPS: List<PermGroup> = listOf(
        PermGroup("Tasks", listOf(
            PermItem(Perm.TASK_CREATE, "Create tasks for themselves by form or voice."),
            PermItem(Perm.TASK_ASSIGN, "Assign, reassign and escalate tasks to other people; set manual task numbers."),
            PermItem(Perm.TASK_BULK, "Import many tasks at once from Excel or CSV."),
            PermItem(Perm.TASK_DELETE_ANY, "Delete tasks created by anyone in the organisation."),
            PermItem(Perm.TASK_VIEW_ALL, "See every task in the organisation and the admin dashboard."),
        )),
        PermGroup("Approvals", listOf(PermItem(Perm.EXTENSION_APPROVE, "Approve or reject deadline extension requests."))),
        PermGroup("People & access", listOf(
            PermItem(Perm.EMPLOYEE_MANAGE, "Invite, edit and deactivate employees; manage teams."),
            PermItem(Perm.ROLE_MANAGE, "Create and edit roles and their permissions."),
        )),
        PermGroup("Setup", listOf(
            PermItem(Perm.CATEGORY_MANAGE, "Create categories and control task numbering."),
            PermItem(Perm.ORG_MANAGE, "Edit organisation profile and carry-forward rules."),
            PermItem(Perm.BRANDING_MANAGE, "Change app name, colours, logo and the application whitelist."),
            PermItem(Perm.NOTIFICATION_RULES_MANAGE, "Configure reminders, channels and escalation."),
        )),
        PermGroup("Reports", listOf(
            PermItem(Perm.REPORT_VIEW, "Open reports and analytics."),
            PermItem(Perm.REPORT_EXPORT, "Download reports as PDF or Excel and schedule them."),
            PermItem(Perm.EXPENSE_VIEW_ALL, "See every member’s expense entries and totals (read-only)."),
        )),
    )

    val BASE_ROLES = listOf(SystemRole.Admin, SystemRole.Manager, SystemRole.Employee)

    val NEW_DRAFT = RoleDraft(permissions = setOf(Perm.TASK_CREATE))

    fun toDraft(r: RoleDef) = RoleDraft(r.name, r.description.orEmpty(), r.baseRole, r.permissions.toSet())

    /** The System Administrator role always has every permission and cannot be changed. */
    fun isLocked(r: RoleDef?) = r != null && r.system && r.baseRole == SystemRole.Admin

    fun isDirty(role: RoleDef?, d: RoleDraft): Boolean =
        role == null || role.name != d.name || role.description.orEmpty() != d.description || role.baseRole != d.baseRole || role.permissions.toSet() != d.permissions

    fun validate(d: RoleDraft): Map<String, String> {
        val e = linkedMapOf<String, String>()
        if (d.name.isBlank()) e["name"] = "Name is required"
        if (d.permissions.isEmpty()) e["permissions"] = "Grant at least one permission"
        return e
    }

    fun toggle(d: RoleDraft, perm: String): RoleDraft =
        d.copy(permissions = if (perm in d.permissions) d.permissions - perm else d.permissions + perm)

    fun toggleGroup(d: RoleDraft, keys: Collection<String>, on: Boolean): RoleDraft =
        d.copy(permissions = if (on) d.permissions + keys else d.permissions - keys.toSet())

    fun groupAllOn(d: RoleDraft, group: PermGroup) = group.keys.all { it in d.permissions }

    /** Permissions in catalogue order, so the request is stable. */
    private fun ordered(p: Set<String>) = Perm.ALL.filter { it in p } + p.filter { it !in Perm.ALL }

    fun createRequest(d: RoleDraft) = UpsertRoleRequest(d.name.trim(), d.description.trim().ifEmpty { null }, d.baseRole, ordered(d.permissions))

    fun updatePatch(d: RoleDraft): JsonObject = patch {
        set("name", d.name.trim())
        set("description", d.description.trim().ifEmpty { null })
        set("baseRole", d.baseRole.wire)
        setStrings("permissions", ordered(d.permissions))
    }

    fun memberCount(employees: List<User>?, roleId: String): Int? = employees?.count { it.roleId == roleId }

    fun deleteBody(members: Int?): String =
        if (members != null && members > 0) "$members ${if (members == 1) "person still has" else "people still have"} this role. Move them to another role on the Employees page first — the deletion will be refused otherwise."
        else "This custom role will be removed permanently."
}

fun List<Team>.byId(id: String?): Team? = firstOrNull { it.id == id }
