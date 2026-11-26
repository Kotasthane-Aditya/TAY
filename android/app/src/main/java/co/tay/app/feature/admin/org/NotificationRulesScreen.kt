package co.tay.app.feature.admin.org

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.FieldFrame
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TaySwitchRow
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.domain.model.EscalateTo
import co.tay.app.domain.model.NotificationEvent
import co.tay.app.feature.admin.people.LoadableBox
import com.composables.icons.lucide.AlarmClock
import com.composables.icons.lucide.BellRing
import com.composables.icons.lucide.CalendarClock
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.OctagonAlert
import com.composables.icons.lucide.PenLine
import com.composables.icons.lucide.UserPlus
import co.tay.app.core.i18n.tr

@Composable
fun NotificationRulesScreen(vm: NotificationRulesViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    NotificationRulesContent(state, vm)
}

private fun eventIcon(e: NotificationEvent): ImageVector = when (e) {
    NotificationEvent.TaskAssigned -> Lucide.UserPlus
    NotificationEvent.TaskUpdated -> Lucide.PenLine
    NotificationEvent.DeadlineApproaching -> Lucide.CalendarClock
    NotificationEvent.FollowUpDue -> Lucide.AlarmClock
    NotificationEvent.TaskOverdue -> Lucide.OctagonAlert
}

@Composable
fun NotificationRulesContent(state: NotificationRulesUiState, vm: NotificationRulesViewModel) {
    val c = TayTheme.colors
    ScreenScaffold(title = tr("Notification rules")) { padding ->
        ContentWidth(Modifier.padding(padding)) {
            LoadableBox(state.load, vm::refresh) { cards ->
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(minSize = 340.dp),
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = 4.dp, bottom = 32.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Text(tr("Decide who gets notified, how, and when tasks escalate"), style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    }
                    if (cards.isEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                        TayCard { EmptyState(tr("No notification rules configured"), icon = Lucide.BellRing) }
                    }
                    items(cards, key = { it.rule.id }) { card -> RuleCard(card, vm) }
                }
            }
        }
    }
}

@Composable
private fun RuleCard(card: RuleCardState, vm: NotificationRulesViewModel) {
    val c = TayTheme.colors
    val rule = card.rule
    val d = card.draft
    val meta = RuleRules.meta(rule.event)
    val id = rule.id
    TayCard(contentPadding = 0.dp) {
        Column {
            Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                androidx.compose.foundation.layout.Box(
                    Modifier.size(40.dp).clip(CircleShape).background(if (d.enabled) c.brandSoftOpaque else c.surface2),
                    contentAlignment = Alignment.Center,
                ) { Icon(eventIcon(rule.event), null, Modifier.size(20.dp), tint = if (d.enabled) c.brandStrong else c.subtle) }
                TaySwitchRow(d.enabled, { vm.setEnabled(id, it) }, RuleRules.label(rule.event), Modifier.weight(1f), description = meta.description)
            }
            TayDivider()
            Column(Modifier.padding(16.dp).alpha(if (d.enabled) 1f else 0.6f), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                FieldFrame(tr("Channels"), error = card.errors["channels"]) {
                    ChoiceChips(
                        options = RuleRules.CHANNELS.map { Option(it, it.label, enabled = d.enabled) }, selected = d.channels,
                        onToggle = { vm.toggleChannel(id, it) },
                    )
                }
                if (meta.hasLead) {
                    TayDropdown(
                        options = RuleRules.leadOptions(d.leadMinutes).map { Option(it.first, it.second) }, selected = d.leadMinutes,
                        onSelected = { vm.setLead(id, it) }, label = tr("Send"), enabled = d.enabled, error = card.errors["leadMinutes"],
                    )
                }
                if (meta.hasEscalation) {
                    TayDropdown(
                        options = RuleRules.ESCALATE_HOURS.map { Option(it, tr("{it} hours overdue", "it" to it)) }, selected = RuleRules.escalateHours(d),
                        onSelected = { vm.setEscalateHours(id, it) }, label = tr("Escalate after"), enabled = d.enabled, error = card.errors["escalateAfterHours"],
                    )
                    TayDropdown(
                        options = listOf(Option(EscalateTo.Manager, tr("Assignee’s manager")), Option(EscalateTo.Admin, tr("Organisation admins"))), selected = RuleRules.escalateTo(d),
                        onSelected = { vm.setEscalateTo(id, it) }, label = tr("Escalate to"), enabled = d.enabled, error = card.errors["escalateTo"],
                    )
                }
            }
            TayDivider()
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.weight(1f)) {
                    if (card.dirty) TayBadge(tr("Unsaved changes"), tone = Tone.Warning)
                    else Text(if (rule.enabled) tr("Active") else tr("Off"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                }
                TayButton(tr("Reset"), { vm.reset(id) }, variant = ButtonVariant.Ghost, size = ButtonSize.Sm, enabled = card.dirty && !card.saving)
                TayButton(tr("Save"), { vm.save(id) }, size = ButtonSize.Sm, enabled = card.dirty, loading = card.saving)
            }
        }
    }
}
