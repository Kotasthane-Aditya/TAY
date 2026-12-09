package co.tay.app.feature.celebrations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.imePadding
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.InlineLoader
import co.tay.app.core.designsystem.components.SectionTitle
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.i18n.tr
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.feature.admin.people.CelebrationKind
import co.tay.app.feature.admin.people.KindIcon
import co.tay.app.feature.capture.VoiceCaptureActions
import co.tay.app.feature.capture.VoiceCaptureBox
import com.composables.icons.lucide.Cake
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Sparkles
import com.composables.icons.lucide.Trash2

/** Everything the "My dates" part of the screen needs from its two ViewModels, so the screen composable stays small. */
class MyDatesActions(
    val voice: VoiceCaptureActions,
    val setText: (String) -> Unit,
    val parse: () -> Unit,
    val editDraft: (String, (CelebrationDraft) -> CelebrationDraft) -> Unit,
    val removeDraft: (String) -> Unit,
    val cancelReview: () -> Unit,
    val saveReview: () -> Unit,
    val openAdd: () -> Unit,
    val openEdit: (MyCelebration) -> Unit,
    val askDelete: (MyCelebration) -> Unit,
    val retry: () -> Unit,
    val editForm: ((CelebrationDraft) -> CelebrationDraft) -> Unit,
    val saveForm: () -> Unit,
    val closeEditor: () -> Unit,
    val confirmDelete: () -> Unit,
    val cancelDelete: () -> Unit,
)

/** The quick-add card, then the "My dates" list (Today / This week / Later). Added to the screen's LazyColumn. */
fun LazyListScope.myDatesItems(my: MyCelebrationsState, quick: CelebrationQuickAddState, a: MyDatesActions) {
    item(key = "my-quick-add") { QuickAddCard(quick, a) }
    item(key = "my-title") {
        val c = TayTheme.colors
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(tr("My dates"), style = MaterialTheme.typography.titleMedium, color = c.fg)
                Text(tr("Birthdays and anniversaries of people you know. Only you can see them."), style = MaterialTheme.typography.bodySmall, color = c.subtle)
            }
        }
    }
    when (val load = my.load) {
        Loadable.Loading -> item(key = "my-loading") { InlineLoader() }
        is Loadable.Failed -> item(key = "my-failed") { ErrorState(load.error, onRetry = a.retry) }
        is Loadable.Content -> {
            val groups = my.groups
            if (groups.isEmpty) item(key = "my-empty") {
                TayCard {
                    EmptyState(
                        tr("No dates yet"), icon = Lucide.Cake,
                        body = tr("Type or say a birthday or anniversary above, or add one manually."),
                        action = { TayButton(tr("Add manually"), a.openAdd, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Plus) },
                    )
                }
            } else {
                group(tr("Today"), groups.today, a)
                group(tr("This week"), groups.week, a)
                group(tr("Later"), groups.later, a)
            }
        }
    }
}

private fun LazyListScope.group(label: String, items: List<MyCelebration>, a: MyDatesActions) {
    if (items.isEmpty()) return
    item(key = "my-group-$label") {
        TayCard(contentPadding = 0.dp) {
            Column {
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) { SectionTitle(label) }
                items.forEachIndexed { i, e ->
                    if (i > 0) TayDivider()
                    MyDateRow(e, a)
                }
            }
        }
    }
}

@Composable
private fun QuickAddCard(quick: CelebrationQuickAddState, a: MyDatesActions) {
    val c = TayTheme.colors
    val v = quick.voice
    val busy = quick.busy != QuickBusy.None
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            val review = quick.review
            if (review == null) {
                VoiceCaptureBox(
                    state = v, actions = a.voice, onText = a.setText,
                    placeholder = tr("Type or speak: remind me on 31 Dec to wish Aditya happy birthday"),
                    fieldDescription = tr("Birthday or anniversary to add"), micDescription = tr("Speak a birthday or anniversary"),
                    idleHint = tr("Tap the mic and say it in any language, e.g. “Priya's anniversary is on 14 Feb”."),
                    offlineHint = tr("You're offline. Dictation on this device still works; the assistant reads it when you're back online."),
                    busy = busy, onSubmit = a.parse,
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(
                            tr("Add"), a.parse, Modifier.weight(1f), loading = quick.busy == QuickBusy.Parsing,
                            enabled = !busy && !v.isActive && !v.transcribing && v.text.isNotBlank(), leadingIcon = Lucide.Sparkles,
                        )
                        TayButton(tr("Add manually"), a.openAdd, Modifier.weight(1f), variant = ButtonVariant.Secondary, enabled = !busy, leadingIcon = Lucide.Plus)
                    }
                }
            } else {
                Text(
                    tr("{count, plural, one {I found # date. Check it, then save.} other {I found # dates. Check them, then save.}}", "count" to review.drafts.size),
                    style = MaterialTheme.typography.bodyMedium, color = c.muted,
                )
                review.drafts.forEachIndexed { i, d ->
                    CelebrationDraftCard(
                        d, i, review.drafts.size, onChange = { change -> a.editDraft(d.candidateId, change) }, mode = CelebrationCardMode.Remove,
                        onRemove = { a.removeDraft(d.candidateId) }, serverErrors = review.serverErrors[d.candidateId].orEmpty(),
                        disabled = busy, showErrors = review.showErrors,
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TayButton(
                        tr("Save"), a.saveReview, Modifier.weight(1f), loading = quick.busy == QuickBusy.Saving, enabled = !busy,
                    )
                    TayButton(tr("Cancel"), a.cancelReview, Modifier.weight(1f), variant = ButtonVariant.Secondary, enabled = !busy)
                }
            }
            quick.message?.let { InfoBanner(it, tone = if (quick.nothingFound) Tone.Info else Tone.Warning) }
        }
    }
}

@Composable
private fun MyDateRow(e: MyCelebration, a: MyDatesActions) {
    val c = TayTheme.colors
    val kind = MyCelebrationRules.kindOf(e.kind)
    val extras = listOfNotNull(MyCelebrationRules.dayMonth(e.month, e.day), MyCelebrationRules.yearsLabel(e)).joinToString(" · ")
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        KindIcon(kind, size = 20.dp)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(e.name, Modifier.weight(1f, fill = false), style = MaterialTheme.typography.titleSmall, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (e.source == "ai") Icon(Lucide.Sparkles, tr("Added by the assistant"), Modifier.size(14.dp), tint = c.brandStrong)
            }
            Text("${MyCelebrationRules.kindLabel(kind)} · $extras", style = MaterialTheme.typography.bodySmall, color = c.subtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            e.note?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = c.muted, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        }
        TayBadge(MyCelebrationRules.whenLabel(e), tone = if (e.daysAway == 0) Tone.Success else if (e.daysAway < 7) Tone.Brand else Tone.Neutral)
        TayIconButton(Lucide.Pencil, tr("Edit {name}", "name" to e.name), { a.openEdit(e) })
        TayIconButton(Lucide.Trash2, tr("Delete {name}", "name" to e.name), { a.askDelete(e) })
    }
}

/** The add / edit sheet and the delete confirmation. Call once from the screen. */
@Composable
fun MyDatesDialogs(my: MyCelebrationsState, a: MyDatesActions) {
    my.editor?.let { ed ->
        // Same dialog as the Accounts forms: title, one intro line, fields, Cancel + the action named after what is added.
        TayDialog(
            title = if (ed.editingId == null) tr("Add birthday or anniversary") else tr("Edit date"),
            onDismiss = { if (!ed.saving) a.closeEditor() },
            confirmLabel = when {
                ed.editingId != null -> tr("Save changes")
                ed.draft.kind == CelebrationKind.Birthday -> tr("Add birthday")
                else -> tr("Add anniversary")
            },
            onConfirm = a.saveForm, loading = ed.saving,
            modifier = Modifier.padding(16.dp).widthIn(max = AppDimensions.FormMaxWidth),
        ) {
            if (ed.editingId == null) Text(tr("Saved only for you. You get a reminder on the day."), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
            CelebrationFields(ed.draft, ed.visibleErrors, a.editForm, enabled = !ed.saving)
        }
    }
    my.deleting?.let { e ->
        ConfirmDialog(
            title = tr("Delete this date?"), message = tr("{name} will be removed from your list.", "name" to e.name), confirmLabel = tr("Delete"),
            destructive = true, loading = my.deleteBusy, onConfirm = a.confirmDelete, onDismiss = a.cancelDelete,
        )
    }
}
