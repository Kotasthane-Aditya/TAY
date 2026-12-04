package co.tay.app.feature.admin.people

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.designsystem.parseHexColor
import co.tay.app.core.navigation.AdminHierarchy
import co.tay.app.core.navigation.LocalCurrentUser
import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.Category
import co.tay.app.domain.model.CategoryType
import co.tay.app.domain.model.Designation
import co.tay.app.domain.model.DesignationStatus
import co.tay.app.domain.model.RoleDef
import co.tay.app.domain.model.User
import com.composables.icons.lucide.ClipboardCheck
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.UserCheck
import com.composables.icons.lucide.UserPlus
import com.composables.icons.lucide.UserX
import com.composables.icons.lucide.Users
import java.time.LocalDate
import co.tay.app.core.i18n.tr

@Composable
fun EmployeesScreen(nav: NavHostController, vm: EmployeesViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val categories by vm.categories.collectAsStateWithLifecycle()
    val me = LocalCurrentUser.current
    EmployeesContent(
        state = state,
        departments = categories.filter { it.type == CategoryType.Department },
        meId = me?.id,
        actions = EmployeesActions(
            onRefresh = vm::refresh, onQuery = vm::onQuery, onRoleFilter = vm::onRoleFilter, onStatusFilter = vm::onStatusFilter,
            onAdd = vm::openNew, onEdit = vm::openEdit, onToggle = vm::askToggle,
            onReview = { vm.requestJoinRequestsTab(); nav.navigate(AdminHierarchy) },
            onForm = vm::edit, onPost = vm::choosePost, onRole = vm::chooseRole,
            onSave = { vm.save() }, onCloseEditor = vm::closeEditor,
            onConfirmToggle = vm::confirmToggle, onCancelToggle = vm::cancelToggle,
        ),
    )
}

class EmployeesActions(
    val onRefresh: () -> Unit, val onQuery: (String) -> Unit, val onRoleFilter: (String) -> Unit, val onStatusFilter: (RowStatus?) -> Unit,
    val onAdd: () -> Unit, val onEdit: (User) -> Unit, val onToggle: (User) -> Unit, val onReview: () -> Unit,
    val onForm: ((EmployeeForm) -> EmployeeForm, String?) -> Unit, val onPost: (String) -> Unit, val onRole: (String) -> Unit,
    val onSave: () -> Unit, val onCloseEditor: () -> Unit, val onConfirmToggle: () -> Unit, val onCancelToggle: () -> Unit,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EmployeesContent(state: EmployeesUiState, departments: List<Category>, meId: String?, actions: EmployeesActions) {
    val c = TayTheme.colors
    val data = state.data
    ScreenScaffold(
        title = tr("Employees"),
        floatingActionButton = {
            if (data != null && data.roles.isNotEmpty()) {
                ExtendedFloatingActionButton(
                    onClick = actions.onAdd, containerColor = c.brand, contentColor = c.brandFg,
                    icon = { Icon(Lucide.UserPlus, null) }, text = { Text(tr("Add employee")) },
                )
            }
        },
    ) { padding ->
        ContentWidth(Modifier.padding(padding)) {
            LoadableBox(state.load, actions.onRefresh) { d ->
                val list = state.visible
                val pending = EmployeeRules.pendingCount(d.employees)
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 320.dp),
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 4.dp, bottom = 96.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Text(tr("Invite people, set their post, role, department and manager"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    }
                    if (pending > 0) item(span = { GridItemSpan(maxLineSpan) }) {
                        InfoBanner(
                            text = tr("{count, plural, one {# person joined with your link and is waiting for approval.} other {# people joined with your link and are waiting for approval.}}", "count" to pending),
                            tone = Tone.Warning,
                            action = { TayButton(tr("Review"), actions.onReview, variant = ButtonVariant.Ghost, size = ButtonSize.Sm) },
                        )
                    }
                    item(span = { GridItemSpan(maxLineSpan) }) { Filters(state, d.roles, actions) }
                    if (list.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                        TayCard { EmptyState(tr("No employees match"), body = tr("Try a different search or filter."), icon = Lucide.Users) }
                    }
                    items(list, key = { it.id }) { u ->
                        EmployeeCard(u, d, departments, meId, actions)
                    }
                }
            }
        }
    }

    state.editor?.let { e ->
        EmployeeDialog(
            editor = e,
            roles = data?.roles.orEmpty(),
            designations = data?.designations.orEmpty(),
            departments = departments,
            managers = data?.let { EmployeeRules.managerCandidates(it.employees, e.target?.id) }.orEmpty(),
            actions = actions,
        )
    }
    state.toggling?.let { u ->
        ConfirmDialog(
            title = if (u.active) tr("Deactivate {name}?", "name" to u.name) else tr("Reactivate {name}?", "name" to u.name),
            message = if (u.active) tr("Deactivated users can't sign in and can't receive new assignments. Their existing tasks and history are kept — reassign open tasks from the Task manager.")
            else tr("They will be able to sign in again and receive new assignments."),
            confirmLabel = if (u.active) tr("Deactivate") else tr("Reactivate"),
            onConfirm = actions.onConfirmToggle, onDismiss = actions.onCancelToggle,
            destructive = u.active, loading = state.toggleBusy,
        )
    }
}

@Composable
private fun Filters(state: EmployeesUiState, roles: List<RoleDef>, actions: EmployeesActions) {
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            SearchField(state.query, actions.onQuery, placeholder = tr("Search name or email"))
            TayDropdown(
                options = listOf(Option("", tr("All roles"))) + roles.map { Option(it.id, it.name) },
                selected = state.roleFilter, onSelected = actions.onRoleFilter, label = tr("Role"),
            )
            ChoiceChips(
                options = listOf(RowStatus.Active, RowStatus.Pending, RowStatus.Inactive).map { Option(it, it.label) },
                selected = setOfNotNull(state.statusFilter),
                onToggle = { actions.onStatusFilter(if (state.statusFilter == it) null else it) },
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EmployeeCard(u: User, data: EmployeesData, departments: List<Category>, meId: String?, actions: EmployeesActions) {
    val c = TayTheme.colors
    val status = EmployeeRules.statusOf(u)
    val roleName = data.roles.firstOrNull { it.id == u.roleId }?.name ?: u.role.displayName()
    val dept = departments.firstOrNull { it.id == u.departmentId }
    val post: Designation? = data.designations.firstOrNull { it.id == u.designationId }
    val manager = data.employees.firstOrNull { it.id == u.managerId }
    val dim = status == RowStatus.Inactive || status == RowStatus.Rejected
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(u.name, u.avatarColor, size = 40.dp)
                Column(Modifier.weight(1f)) {
                    Text(
                        if (u.id == meId) tr("{name} (you)", "name" to u.name) else u.name,
                        style = MaterialTheme.typography.titleSmall, color = if (dim) c.muted else c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis,
                    )
                    if (u.email.isNotBlank()) Text(u.email, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                TayBadge(
                    status.label,
                    tone = when (status) { RowStatus.Active -> Tone.Success; RowStatus.Pending -> Tone.Warning; RowStatus.Inactive -> Tone.Danger; RowStatus.Rejected -> Tone.Neutral },
                )
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (status == RowStatus.Pending) TayBadge(tr("Role set on approval"))
                else TayBadge(roleName, tone = u.role.tone())
                u.designationName?.let { TayBadge(it, tone = Tone.Brand) }
                if (post?.status == DesignationStatus.PendingReview) TayBadge(tr("New post"), tone = Tone.Warning)
                dept?.let { TayBadge(it.name, dot = parseHexColor(it.color)) }
            }
            val facts = buildList {
                manager?.let { add(tr("Reports to {name}", "name" to it.name)) }
                u.joinedOn?.let { parseYmd(it) }?.let { add(tr("Joined {dateOnly}", "dateOnly" to Format.dateOnly(it))) }
            }
            if (facts.isNotEmpty()) Text(facts.joinToString("  ·  "), style = MaterialTheme.typography.bodySmall, color = c.muted)
            if (status == RowStatus.Pending) {
                TayButton(tr("Review request"), actions.onReview, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.ClipboardCheck)
            } else if (status != RowStatus.Rejected) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TayButton(tr("Edit"), { actions.onEdit(u) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Pencil)
                    if (u.id != meId) {
                        TayButton(
                            if (u.active) tr("Deactivate") else tr("Reactivate"), { actions.onToggle(u) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm,
                            leadingIcon = if (u.active) Lucide.UserX else Lucide.UserCheck,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EmployeeDialog(
    editor: EmployeeEditor,
    roles: List<RoleDef>,
    designations: List<Designation>,
    departments: List<Category>,
    managers: List<User>,
    actions: EmployeesActions,
) {
    val f = editor.form
    val err = editor.errors
    val today = LocalDate.now()
    val role = roles.firstOrNull { it.id == f.roleId }
    TayDialog(
        title = if (editor.isNew) tr("Add employee") else tr("Edit employee"),
        onDismiss = actions.onCloseEditor,
        confirmLabel = if (editor.isNew) tr("Send invitation") else tr("Save changes"),
        onConfirm = actions.onSave,
        loading = editor.saving,
        modifier = Modifier.padding(16.dp),
    ) {
        Text(
            if (editor.isNew) tr("They will get an email invitation to join your organisation.") else editor.target?.email.orEmpty(),
            style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle,
        )
        TayTextField(f.name, { v -> actions.onForm({ it.copy(name = v) }, "name") }, label = tr("Full name"), required = true, error = err["name"], maxLength = 160)
        if (editor.isNew) {
            TayTextField(f.email, { v -> actions.onForm({ it.copy(email = v) }, "email") }, label = tr("Work email"), required = true, error = err["email"], keyboardType = androidx.compose.ui.text.input.KeyboardType.Email)
        }
        TayTextField(f.phone, { v -> actions.onForm({ it.copy(phone = v) }, "phone") }, label = tr("Phone"), error = err["phone"], keyboardType = androidx.compose.ui.text.input.KeyboardType.Phone, maxLength = 40)
        if (designations.isNotEmpty()) {
            DesignationPickerField(
                posts = designations, value = f.designationId, onChange = actions.onPost, label = tr("Post"), noneLabel = tr("No post"), error = err["designationId"],
                hint = if (editor.isNew) tr("Picking a post pre-selects its mapped access role.") else null,
            )
        }
        TayDropdown(
            options = roles.map { Option(it.id, it.name) }, selected = f.roleId.ifEmpty { null }, onSelected = actions.onRole,
            label = tr("Role"), required = true, placeholder = tr("Select a role"), error = err["roleId"], hint = role?.description,
        )
        TayDropdown(
            options = listOf(Option("", tr("None"))) + departments.map { Option(it.id, it.name) }, selected = f.departmentId,
            onSelected = { v -> actions.onForm({ it.copy(departmentId = v) }, "departmentId") }, label = tr("Department"), error = err["departmentId"],
        )
        TayPickerField(
            options = listOf(Option("", tr("None"))) + managers.map { Option(it.id, it.name, hint = it.email.ifBlank { null }) },
            selected = setOf(f.managerId), onChange = { v -> actions.onForm({ it.copy(managerId = v.firstOrNull().orEmpty()) }, "managerId") },
            label = tr("Manager"), multi = false, error = err["managerId"],
        )
        DateField(
            f.dateOfBirth, { v -> actions.onForm({ it.copy(dateOfBirth = v) }, "dateOfBirth") }, label = tr("Date of birth"), maxDate = today,
            error = err["dateOfBirth"], hint = tr("Optional. Colleagues only see the day and month."),
        )
        DateField(
            f.joinedOn, { v -> actions.onForm({ it.copy(joinedOn = v) }, "joinedOn") }, label = tr("Date of joining"), maxDate = today,
            error = err["joinedOn"], hint = tr("Used for work anniversaries."),
        )
    }
}
