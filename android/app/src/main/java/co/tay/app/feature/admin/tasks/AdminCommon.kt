package co.tay.app.feature.admin.tasks

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import co.tay.app.core.common.AppResult
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.Avatar
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.domain.model.DirectoryEntry
import co.tay.app.domain.model.SystemRole
import co.tay.app.domain.model.Team
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.UsersRound
import co.tay.app.core.i18n.tr

// Pieces shared by the admin screens (dashboard, task manager, assign, reports).

/** `onTimeRate`, `completionRate` etc. arrive as whole percentages from the server (web `pct`). */
fun pct(n: Double): String = "${Math.round(n)}%"

/** A rate that only means something when there is something to measure it on (e.g. on-time % needs completed tasks): "—" otherwise. */
fun pctOrDash(n: Double, basis: Int): String = if (basis <= 0) "—" else pct(n)

/** Web `fmtHours`: "—" for zero, days beyond 48 h, one decimal under 10 h. */
fun fmtHours(h: Double): String = when {
    h == 0.0 || h.isNaN() -> "—"
    h > 48 -> tr("{value} days", "value" to String.format(java.util.Locale.US, "%.1f", h / 24))
    else -> tr("{value} h", "value" to String.format(java.util.Locale.US, if (h < 10) "%.1f" else "%.0f", h))
}

/** Pure selection logic for assignee pickers (web `PeoplePicker`). */
object AssigneeSelection {
    fun toggle(selected: Set<String>, id: String, single: Boolean): Set<String> = when {
        single -> if (id in selected) emptySet() else setOf(id)
        id in selected -> selected - id
        else -> selected + id
    }

    /** Adds the team's *active* members to the selection. */
    fun applyTeam(selected: Set<String>, team: Team, people: List<DirectoryEntry>): Set<String> {
        val active = people.filter { it.active }.mapTo(HashSet()) { it.id }
        return selected + team.memberIds.filter { it in active }
    }

    /** The team id is only kept while the selection still contains the whole team (web `effectiveTeamId`). */
    fun effectiveTeamId(teamId: String?, teams: List<Team>, selected: Set<String>): String? {
        val t = teams.firstOrNull { it.id == teamId } ?: return null
        return if (t.memberIds.isNotEmpty() && selected.containsAll(t.memberIds)) t.id else null
    }

    /** Active people matching [query] (name or email), by name. */
    fun filter(people: List<DirectoryEntry>, query: String, extra: ((DirectoryEntry) -> Boolean)? = null): List<DirectoryEntry> {
        val s = query.trim().lowercase()
        return people
            .filter { it.active && (extra == null || extra(it)) }
            .filter { s.isEmpty() || it.name.lowercase().contains(s) || it.email.lowercase().contains(s) }
            .sortedBy { it.name.lowercase() }
    }
}

/** Outcome of running one command over many items; each failure is counted, the first message is kept. */
data class BulkOutcome(val ok: Int, val failed: Int, val firstError: String?, val queued: Int)

/** Runs [op] for every item (sequentially, like the web); `Success(true)` means the change was queued offline. */
suspend fun <T> runBulk(items: List<T>, op: suspend (T) -> AppResult<Boolean>): BulkOutcome {
    var ok = 0; var failed = 0; var queued = 0; var first: String? = null
    for (item in items) {
        when (val r = op(item)) {
            is AppResult.Success -> { ok++; if (r.value) queued++ }
            is AppResult.Failure -> { failed++; if (first == null) first = r.error.message }
        }
    }
    return BulkOutcome(ok, failed, first, queued)
}

/** Rows of [columns] equally wide cells (an adaptive card grid inside a scrolling column / LazyColumn item). */
@Composable
fun <T> GridRows(items: List<T>, columns: Int, modifier: Modifier = Modifier, spacing: Dp = 12.dp, itemContent: @Composable (T) -> Unit) {
    val cols = columns.coerceAtLeast(1)
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(spacing)) {
        items.chunked(cols).forEach { chunk ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(spacing)) {
                chunk.forEach { Box(Modifier.weight(1f)) { itemContent(it) } }
                repeat(cols - chunk.size) { Box(Modifier.weight(1f)) }
            }
        }
    }
}

/** Card with a title row and arbitrary content (web `ChartCard`). */
@Composable
fun SectionCard(title: String, modifier: Modifier = Modifier, subtitle: String? = null, content: @Composable () -> Unit) {
    TayCard(modifier) {
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            CardHeader(title, subtitle = subtitle)
            content()
        }
    }
}

private fun roleLabel(r: SystemRole) = when (r) {
    SystemRole.Admin -> tr("Admin"); SystemRole.Manager -> tr("Manager"); SystemRole.Employee -> tr("Employee"); SystemRole.Individual -> tr("Individual")
}

/**
 * Searchable checklist of active people with team quick-select chips, optional per-person open-task counts and an optional
 * note field (web `PeoplePicker` + `AssignModal`). [onConfirm] gets the selection, the team that is still fully selected, and the note.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PeoplePickerSheet(
    title: String,
    people: List<DirectoryEntry>,
    selected: Set<String>,
    onDismiss: () -> Unit,
    onConfirm: (selected: Set<String>, teamId: String?, note: String) -> Unit,
    subtitle: String? = null,
    teams: List<Team> = emptyList(),
    workload: Map<String, Int> = emptyMap(),
    single: Boolean = false,
    filter: ((DirectoryEntry) -> Boolean)? = null,
    confirmLabel: String = tr("Done"),
    destructiveConfirm: Boolean = false,
    emptySelectionError: String = tr("Pick at least one person"),
    noteLabel: String? = null,
    notePlaceholder: String? = null,
    initialTeamId: String? = null,
    busy: Boolean = false,
) {
    val c = TayTheme.colors
    var draft by remember { mutableStateOf(selected) }
    var teamId by remember { mutableStateOf(initialTeamId) }
    var query by rememberSaveable { mutableStateOf("") }
    var note by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    val shown = remember(people, query, filter) { AssigneeSelection.filter(people, query, filter) }

    TayBottomSheet(onDismiss = onDismiss, title = title) {
        subtitle?.let { Text(it, Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.bodySmall, color = c.muted) }
        SearchField(query, { query = it }, Modifier.padding(horizontal = 16.dp, vertical = 8.dp), placeholder = tr("Search by name or email"))
        if (teams.isNotEmpty() && !single) {
            Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(tr("Add team"), style = MaterialTheme.typography.labelSmall, color = c.subtle)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    teams.forEach { t ->
                        androidx.compose.material3.AssistChip(
                            onClick = { draft = AssigneeSelection.applyTeam(draft, t, people); teamId = t.id; error = null },
                            label = { Text("${t.name} (${t.memberIds.size})", style = MaterialTheme.typography.labelMedium) },
                            leadingIcon = { androidx.compose.material3.Icon(Lucide.UsersRound, null, Modifier.padding(0.dp)) },
                        )
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(tr("{count} selected", "count" to draft.size), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            if (!single && draft.isNotEmpty()) TayButton(tr("Clear"), { draft = emptySet(); teamId = null }, variant = ButtonVariant.Ghost, size = co.tay.app.core.designsystem.components.ButtonSize.Sm)
        }
        LazyColumn(Modifier.weight(1f, fill = false)) {
            if (shown.isEmpty()) item { Text(tr("No people match."), Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium, color = c.muted) }
            items(shown, key = { it.id }) { p ->
                val checked = p.id in draft
                val open = workload[p.id]
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp)
                        .clickable(role = if (single) Role.RadioButton else Role.Checkbox) { draft = AssigneeSelection.toggle(draft, p.id, single); error = null }
                        .semantics { this.selected = checked }
                        .padding(horizontal = 16.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (single) RadioButton(checked, null, colors = RadioButtonDefaults.colors(selectedColor = c.brand))
                    else Checkbox(checked, null, colors = CheckboxDefaults.colors(checkedColor = c.brand, checkmarkColor = c.brandFg))
                    Avatar(p.name, p.avatarColor, size = 32.dp)
                    Column(Modifier.weight(1f)) {
                        Text(p.name, style = MaterialTheme.typography.bodyMedium, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        if (p.email.isNotBlank()) Text(p.email, style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            TayBadge(roleLabel(p.role), tone = when (p.role) { SystemRole.Admin -> Tone.Brand; SystemRole.Manager -> Tone.Info; else -> Tone.Neutral })
                            if (open != null) Text(tr("{count} open", "count" to open), style = MaterialTheme.typography.bodySmall, color = if (open >= 8) c.danger else if (open >= 5) c.warning else c.muted)
                        }
                    }
                }
            }
        }
        Column(Modifier.fillMaxWidth().imePadding().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (noteLabel != null) TayTextField(note, { note = it }, label = noteLabel, placeholder = notePlaceholder, singleLine = false, minLines = 2, maxLines = 4)
            error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.danger) }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton(tr("Cancel"), onDismiss, Modifier.weight(1f), variant = ButtonVariant.Outline, enabled = !busy)
                TayButton(
                    confirmLabel,
                    { if (draft.isEmpty() && noteLabel != null) error = emptySelectionError else onConfirm(draft, AssigneeSelection.effectiveTeamId(teamId, teams, draft), note.trim()) },
                    Modifier.weight(1f), variant = if (destructiveConfirm) ButtonVariant.Danger else ButtonVariant.Primary, loading = busy,
                )
            }
        }
    }
}

/** What the reassign / escalate sheet is acting on. */
data class AssignAction(val taskIds: List<String>, val escalate: Boolean, val subject: String?)

/** Reassign or escalate one or more tasks (web `AssignModal`). Escalation can only target admins and managers. */
@Composable
fun AssignActionSheet(
    action: AssignAction,
    people: List<DirectoryEntry>,
    teams: List<Team>,
    busy: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (assigneeIds: List<String>, note: String?) -> Unit,
) {
    val escalate = action.escalate
    val plural = action.taskIds.size > 1
    PeoplePickerSheet(
        title = if (escalate) (if (plural) tr("Escalate tasks") else tr("Escalate task")) else (if (plural) tr("Reassign tasks") else tr("Reassign task")),
        subtitle = (action.subject ?: tr("{count, plural, one {# task selected} other {# tasks selected}}", "count" to action.taskIds.size)) +
            if (escalate) tr("\nEscalated tasks are flagged and handed to a manager or admin, who is notified immediately.") else "",
        people = people,
        selected = emptySet(),
        teams = if (escalate) emptyList() else teams,
        filter = if (escalate) { p -> p.role == SystemRole.Admin || p.role == SystemRole.Manager } else null,
        confirmLabel = if (escalate) tr("Escalate") else tr("Reassign"),
        destructiveConfirm = escalate,
        emptySelectionError = if (escalate) tr("Pick a manager or admin") else tr("Pick at least one person"),
        noteLabel = tr("Note (optional)"),
        notePlaceholder = if (escalate) tr("Why is this being escalated?") else tr("Context for the new assignee"),
        busy = busy,
        onDismiss = onDismiss,
        onConfirm = { ids, _, note -> onSubmit(ids.toList(), note.ifBlank { null }) },
    )
}
