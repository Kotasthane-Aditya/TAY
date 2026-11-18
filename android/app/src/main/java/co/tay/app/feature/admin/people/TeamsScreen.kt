package co.tay.app.feature.admin.people

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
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
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.AvatarPerson
import co.tay.app.core.designsystem.components.AvatarStack
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.Team
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.UsersRound

@Composable
fun TeamsScreen(vm: TeamsViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val people by vm.people.collectAsStateWithLifecycle()
    TeamsContent(
        state, people, onRefresh = vm::refresh, onNew = vm::openNew, onEdit = vm::openEdit, onDelete = vm::askDelete,
        onName = vm::onName, onMembers = vm::onMembers, onSave = vm::save, onCloseEditor = vm::closeEditor,
        onConfirmDelete = vm::confirmDelete, onCancelDelete = vm::cancelDelete,
    )
}

@Composable
fun TeamsContent(
    state: TeamsUiState,
    people: List<DirectoryEntry>,
    onRefresh: () -> Unit,
    onNew: () -> Unit,
    onEdit: (Team) -> Unit,
    onDelete: (Team) -> Unit,
    onName: (String) -> Unit,
    onMembers: (Set<String>) -> Unit,
    onSave: () -> Unit,
    onCloseEditor: () -> Unit,
    onConfirmDelete: () -> Unit,
    onCancelDelete: () -> Unit,
) {
    val c = TayTheme.colors
    ScreenScaffold(
        title = "Teams",
        floatingActionButton = {
            if (state.teams != null) ExtendedFloatingActionButton(onClick = onNew, containerColor = c.brand, contentColor = c.brandFg, icon = { Icon(Lucide.Plus, null) }, text = { Text("New team") })
        },
    ) { padding ->
        ContentWidth(Modifier.padding(padding)) {
            LoadableBox(state.load, onRefresh) { teams ->
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 300.dp),
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 4.dp, bottom = 96.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Text("Group people so you can assign work to a whole team at once", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    }
                    if (teams.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                        TayCard {
                            EmptyState(
                                "No teams yet", body = "Create a team to quickly assign tasks to a group of people.", icon = Lucide.UsersRound,
                                action = { TayButton("New team", onNew, leadingIcon = Lucide.Plus) },
                            )
                        }
                    }
                    items(teams, key = { it.id }) { t -> TeamCard(t, people, onEdit, onDelete) }
                }
            }
        }
    }

    state.editor?.let { e ->
        val options = people.filter { it.active || it.id in e.memberIds }.sortedBy { it.name.lowercase() }
            .map { Option(it.id, if (it.active) it.name else "${it.name} (deactivated)", hint = it.email.takeIf { m -> m.isNotBlank() }) }
        TayDialog(
            title = if (e.isNew) "New team" else "Edit team", onDismiss = onCloseEditor,
            confirmLabel = if (e.isNew) "Create team" else "Save changes", onConfirm = onSave, loading = e.saving,
            modifier = Modifier.padding(16.dp),
        ) {
            TayTextField(e.name, onName, label = "Team name", required = true, placeholder = "e.g. People Ops", error = e.errors["name"], maxLength = 120)
            TayPickerField(
                options = options, selected = e.memberIds, onChange = onMembers, label = "Members", placeholder = "Select members",
                error = e.errors["memberIds"], sheetTitle = "Team members",
            )
            Text(TeamRules.memberLabel(e.memberIds.size) + " selected", style = MaterialTheme.typography.bodySmall, color = c.subtle)
        }
    }
    state.deleting?.let { t ->
        ConfirmDialog(
            title = "Delete team \"${t.name}\"?",
            message = "Members keep their accounts and tasks. Tasks previously assigned to this team stay assigned to the same people.",
            confirmLabel = "Delete team", onConfirm = onConfirmDelete, onDismiss = onCancelDelete, destructive = true, loading = state.deleteBusy,
        )
    }
}

@Composable
private fun TeamCard(t: Team, people: List<DirectoryEntry>, onEdit: (Team) -> Unit, onDelete: (Team) -> Unit) {
    val c = TayTheme.colors
    val members = t.memberIds.mapNotNull { id -> people.firstOrNull { it.id == id } }
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(t.name, style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(TeamRules.memberLabel(t.memberIds.size), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
                AvatarStack(members.map { AvatarPerson(it.name, it.avatarColor) }, max = 4)
            }
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                members.take(6).forEach { m ->
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(m.name, m.avatarColor, size = 24.dp)
                        Text(m.name, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                        if (!m.active) Text("(deactivated)", style = MaterialTheme.typography.bodySmall, color = c.danger)
                    }
                }
                if (members.size > 6) Text("+${members.size - 6} more", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                if (members.isEmpty()) Text("No members yet.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                TayButton("Edit", { onEdit(t) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Pencil)
                TayButton("Delete", { onDelete(t) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, leadingIcon = Lucide.Trash2)
            }
        }
    }
}
