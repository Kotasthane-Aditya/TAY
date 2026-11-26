package co.tay.app.feature.expenses

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import co.tay.app.core.common.ApiError
import co.tay.app.core.common.Loadable
import co.tay.app.core.designsystem.AppDimensions
import co.tay.app.core.designsystem.ContentWidth
import co.tay.app.core.designsystem.TayTheme
import co.tay.app.core.designsystem.charts.ChartLegend
import co.tay.app.core.designsystem.charts.ChartPoint
import co.tay.app.core.designsystem.charts.DonutChart
import co.tay.app.core.designsystem.charts.LineSeries
import co.tay.app.core.designsystem.charts.TrendChart
import co.tay.app.core.designsystem.components.ButtonSize
import co.tay.app.core.designsystem.components.ButtonVariant
import co.tay.app.core.designsystem.components.CardHeader
import co.tay.app.core.designsystem.components.ChoiceChips
import co.tay.app.core.designsystem.components.ConfirmDialog
import co.tay.app.core.designsystem.components.DateField
import co.tay.app.core.designsystem.components.EmptyState
import co.tay.app.core.designsystem.components.ErrorState
import co.tay.app.core.designsystem.components.InfoBanner
import co.tay.app.core.designsystem.components.Option
import co.tay.app.core.designsystem.components.PullRefreshBox
import co.tay.app.core.designsystem.components.ScreenScaffold
import co.tay.app.core.designsystem.components.SearchField
import co.tay.app.core.designsystem.components.SectionTitle
import co.tay.app.core.designsystem.components.Skeleton
import co.tay.app.core.designsystem.components.StatTile
import co.tay.app.core.designsystem.components.TayBadge
import co.tay.app.core.designsystem.components.TayBottomSheet
import co.tay.app.core.designsystem.components.TayButton
import co.tay.app.core.designsystem.components.TayCard
import co.tay.app.core.designsystem.components.TayDialog
import co.tay.app.core.designsystem.components.TayDivider
import co.tay.app.core.designsystem.components.TayDropdown
import co.tay.app.core.designsystem.components.TayIconButton
import co.tay.app.core.designsystem.components.TayPickerField
import co.tay.app.core.designsystem.components.TayTextField
import co.tay.app.core.designsystem.components.Tone
import co.tay.app.core.voice.MicPermissionDialogs
import co.tay.app.core.voice.SpeechConsentDialog
import co.tay.app.core.voice.RecorderState
import co.tay.app.core.voice.SpeechFailure
import co.tay.app.core.voice.SpeechLogic
import co.tay.app.core.voice.WavFormat
import co.tay.app.data.remote.dto.SpeechConsent
import co.tay.app.feature.capture.TranscribeLogic
import co.tay.app.feature.capture.VoiceMode
import co.tay.app.feature.capture.VoicePlanner
import co.tay.app.feature.capture.VoiceLanguages
import co.tay.app.core.voice.rememberMicPermission
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import com.composables.icons.lucide.CircleAlert
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Download
import com.composables.icons.lucide.Info
import com.composables.icons.lucide.Link2
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.PencilLine
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Square
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.Wallet
import co.tay.app.core.i18n.tr

@Composable
fun ExpensesScreen(onOpenTask: (String) -> Unit, vm: ExpensesViewModel = hiltViewModel(), quickVm: QuickAddViewModel = hiltViewModel()) {
    val state by vm.state.collectAsStateWithLifecycle()
    val quick by quickVm.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    LaunchedEffect(vm) {
        vm.events.collect { e ->
            when (e) {
                is ExpensesEvent.Share -> runCatching { context.startActivity(e.intent) }
            }
        }
    }
    // The microphone cannot be used in the background: end dictation/recording (what was captured is kept).
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { quickVm.onBackgrounded() }
    // Speech config (server transcription on/off, consent) is fetched when the screen opens; a failure (404 included) means "off".
    LifecycleEventEffect(Lifecycle.Event.ON_START) { quickVm.refreshSpeechConfig() }

    val mic = rememberMicPermission()
    MicPermissionDialogs(mic)
    LaunchedEffect(quickVm) {
        quickVm.events.collect { e ->
            when (e) {
                QuickAddEvent.StartCapture -> mic.ensure { quickVm.startCapture() }
            }
        }
    }
    if (quick.consentDialog) {
        quick.speechConfig?.consent?.let { consent ->
            SpeechConsentDialog(consent.disclosure, quick.consentBusy, quick.consentError, onAllow = quickVm::allowConsent, onNotNow = quickVm::declineConsent)
        }
    }

    ExpensesContent(
        state = state,
        quickAdd = {
            QuickAddCard(
                state = quick,
                onText = quickVm::setText,
                onParse = quickVm::parse,
                onManual = { vm.openNew(quick.text.trim()) },
                voice = QuickVoiceActions(
                    // Consent first, so the user is not sent through the permission flow for a feature they then decline.
                    onMic = {
                        when {
                            quick.listening -> quickVm.stopListening()
                            quick.plan == VoiceMode.ConsentNeeded -> quickVm.showConsent()
                            else -> mic.ensure { quickVm.startCapture() }
                        }
                    },
                    setLanguage = quickVm::setLanguage, retry = quickVm::retryTranscription, dictateOnDevice = quickVm::dictateOnDevice,
                    allowTranscription = quickVm::showConsent, dismissNotices = quickVm::dismissNotices, dismissIssue = quickVm::dismissSpeechIssue,
                    leave = quickVm::onBackgrounded,
                ),
                onEdit = quickVm::edit,
                onRemove = quickVm::remove,
                onSave = quickVm::save,
                onCancel = quickVm::cancelParsed,
            )
        },
        actions = ExpensesActions(
            setView = vm::setView, setPreset = vm::setPreset, setCustomFrom = vm::setCustomFrom, setCustomTo = vm::setCustomTo,
            setCategories = vm::setCategories, setMembers = vm::setMembers, setQuery = vm::setQuery, clearFilters = vm::clearFilters,
            refresh = vm::refresh, export = vm::exportCsv, edit = vm::openEdit, askDelete = vm::askDelete, openTask = onOpenTask,
            confirmDelete = vm::confirmDelete, cancelDelete = vm::cancelDelete, closeForm = vm::closeForm,
            editForm = vm::editForm, submitForm = vm::submitForm, openNew = { vm.openNew() },
        ),
    )
}

data class ExpensesActions(
    val setView: (AccountsView) -> Unit,
    val setPreset: (DatePreset) -> Unit,
    val setCustomFrom: (java.time.LocalDate?) -> Unit,
    val setCustomTo: (java.time.LocalDate?) -> Unit,
    val setCategories: (Set<ExpenseCategory>) -> Unit,
    val setMembers: (Set<String>) -> Unit,
    val setQuery: (String) -> Unit,
    val clearFilters: () -> Unit,
    val refresh: () -> Unit,
    val export: () -> Unit,
    val edit: (Expense) -> Unit,
    val askDelete: (Expense) -> Unit,
    val openTask: (String) -> Unit,
    val confirmDelete: () -> Unit,
    val cancelDelete: () -> Unit,
    val closeForm: () -> Unit,
    val editForm: (change: (ExpenseForm) -> ExpenseForm, clearError: String?) -> Unit,
    val submitForm: () -> Unit,
    val openNew: () -> Unit = {},
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ExpensesContent(state: ExpensesUiState, quickAdd: @Composable () -> Unit, actions: ExpensesActions) {
    val c = TayTheme.colors
    val f = state.filters
    var selected by remember { mutableStateOf<Expense?>(null) }
    // Keep the detail sheet in sync with the list (e.g. after an edit or a delete).
    val sheetExpense = selected?.let { s -> state.items.firstOrNull { it.id == s.id } }

    ScreenScaffold(
        title = AccountsCopy.PAGE_TITLE,
        actions = { TayIconButton(Lucide.Download, AccountsCopy.exportLabel(state.type), actions.export, enabled = state.items.isNotEmpty() && !state.exporting) },
    ) { padding ->
        ContentWidth {
            PullRefreshBox(refreshing = (state.list as? Loadable.Content)?.refreshing == true, onRefresh = actions.refresh) {
                LazyColumn(
                    Modifier.fillMaxWidth().imePadding(),
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = padding.calculateTopPadding() + 4.dp, bottom = padding.calculateBottomPadding() + 24.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    // Compact header: one scrollable row of views (4 for team viewers, 2 for everyone else).
                    item {
                        ChoiceChips(
                            options = state.views.map { Option(it, it.label) },
                            selected = setOf(state.view), onToggle = actions.setView, scrollable = true,
                            modifier = Modifier.semantics { contentDescription = tr("Accounts view") },
                        )
                    }
                    when {
                        state.incomeUnavailable -> {}
                        state.team -> item { InfoBanner(AccountsCopy.teamReadOnly(state.type)) }
                        state.type == EntryType.Expense -> item { quickAdd() }
                        else -> item { AddIncomeCard(onAdd = { actions.openNew() }) }
                    }

                    if (state.incomeUnavailable) item {
                        TayCard {
                            EmptyState(
                                icon = Lucide.CloudOff,
                                title = ApiError.INCOME_UNAVAILABLE_MESSAGE,
                                body = AccountsCopy.INCOME_UNAVAILABLE_BODY,
                                action = { TayButton(tr("Try again"), actions.refresh, variant = ButtonVariant.Secondary) },
                            )
                        }
                    } else {
                    if ((state.list as? Loadable.Content)?.fromCache == true) item {
                        InfoBanner(AccountsCopy.offlineBanner(state.type), tone = Tone.Warning, icon = Lucide.CloudOff)
                    }
                    item { SummaryCards(state) }
                    item { FiltersCard(state, actions) }
                    item { ChartsSection(state) }
                    if (state.team) item { MemberTotals(state) }

                    item {
                        val items = state.items
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            SectionTitle(if (state.team) tr("Team entries") else tr("Entries"))
                            if (state.list is Loadable.Content) {
                                // Totals only add up entries in the workspace currency; the others are listed, never summed in.
                                val own = ExpenseStats.inCurrency(items, state.currency)
                                Text(
                                    tr("{label} {amount} · {count, plural, one {# entry} other {# entries}}", "label" to AccountsCopy.totalLabel(state.type), "amount" to AccountsCopy.money(state.type, ExpenseStats.sum(own), state.currency), "count" to own.size),
                                    style = MaterialTheme.typography.bodySmall, color = c.muted,
                                )
                                ExpenseStats.otherCurrencyNote(ExpenseStats.otherCurrencies(items, state.currency))?.let {
                                    Text(it, style = MaterialTheme.typography.bodySmall, color = c.muted)
                                }
                            }
                        }
                    }
                    when (val list = state.list) {
                        Loadable.Loading -> items(4) { Skeleton(Modifier.fillMaxWidth(), height = 56.dp) }
                        is Loadable.Failed -> item { ErrorState(list.error, onRetry = actions.refresh) }
                        is Loadable.Content ->
                            if (list.data.isEmpty()) item {
                                TayCard {
                                    EmptyState(
                                        icon = Lucide.Wallet,
                                        title = AccountsCopy.emptyTitle(state.type, f.hasFilters, state.filters.preset, state.filters.range),
                                        body = AccountsCopy.emptyBody(state.type, state.team),
                                        action = if (f.hasFilters) ({ TayButton(tr("Clear filters"), actions.clearFilters, variant = ButtonVariant.Secondary) }) else null,
                                    )
                                }
                            } else items(ExpenseStats.groupByDay(list.data), key = { it.first }) { (day, xs) ->
                                DayGroup(day, xs, state, onClick = { e -> selected = e })
                            }
                    }
                    }
                }
            }
        }
    }

    sheetExpense?.let { e ->
        ExpenseSheet(
            e, canEdit = isEditable(e, state),
            onDismiss = { selected = null },
            onEdit = { selected = null; actions.edit(e) },
            onDelete = { selected = null; actions.askDelete(e) },
            onOpenTask = { selected = null; actions.openTask(it) },
        )
    }
    state.form?.let { ExpenseFormDialog(it, state, actions) }
    state.deleting?.let { e ->
        ConfirmDialog(
            title = AccountsCopy.deleteTitle(e.type), confirmLabel = tr("Delete"), destructive = true, loading = state.deleteBusy,
            message = tr("“{description}” ({money}) will be removed permanently.", "description" to e.description, "money" to AccountsCopy.money(e.type, e.amount, e.currency)),
            onConfirm = actions.confirmDelete, onDismiss = actions.cancelDelete,
        )
    }
}

private fun isEditable(e: Expense, state: ExpensesUiState) = !state.team && e.userId == state.userId

// ---------------------------------------------------------------- summary & filters

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SummaryCards(state: ExpensesUiState) {
    val cards = state.cards
    if (cards == null) {
        Skeleton(Modifier.fillMaxWidth(), height = 80.dp)
        return
    }
    fun cap(p: PeriodTotal) = tr("{count, plural, one {# entry} other {# entries}}", "count" to p.count)
    // No "+" in the big tiles (it would wrap onto its own line); the green tone carries "income" there.
    fun money(v: Double) = ExpenseRules.money(v, state.currency)
    val lead = if (state.type == EntryType.Income) Tone.Success else Tone.Brand
    val rest = if (state.type == EntryType.Income) Tone.Success else Tone.Neutral
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        StatTile(tr("Today"), money(cards.today.total), Modifier.weight(1f).widthIn(min = 140.dp), lead, cap(cards.today))
        StatTile(tr("This week"), money(cards.week.total), Modifier.weight(1f).widthIn(min = 140.dp), rest, cap(cards.week))
        StatTile(tr("This month"), money(cards.month.total), Modifier.weight(1f).widthIn(min = 140.dp), rest, cap(cards.month))
    }
}

@Composable
private fun FiltersCard(state: ExpensesUiState, a: ExpensesActions) {
    val f = state.filters
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ChoiceChips(
                options = DatePreset.entries.map { Option(it, it.label) }, selected = setOf(f.preset), onToggle = a.setPreset,
                modifier = Modifier.semantics { contentDescription = tr("Date range") },
            )
            if (f.preset == DatePreset.Custom) {
                DateField(f.customFrom, a.setCustomFrom, label = tr("From"), maxDate = f.customTo ?: java.time.LocalDate.now(),
                    error = if (f.customInvalid) tr("Start must be before the end") else null)
                DateField(f.customTo, a.setCustomTo, label = tr("To"), minDate = f.customFrom, maxDate = java.time.LocalDate.now())
            }
            SearchField(f.query, a.setQuery, placeholder = AccountsCopy.searchHint(state.type))
            TayPickerField(
                options = categoryOptions(state.type), selected = f.categories, onChange = a.setCategories,
                label = tr("Categories"), placeholder = tr("All categories"), sheetTitle = tr("Categories"),
            )
            if (state.team) {
                TayPickerField(
                    options = state.people.map { Option(it.id, it.name) }, selected = f.members, onChange = a.setMembers,
                    label = tr("Members"), placeholder = tr("Everyone"), sheetTitle = tr("Members"),
                )
            }
        }
    }
}

@Composable
private fun ChartsSection(state: ExpensesUiState) {
    val summary = state.summary
    val range = state.filters.range
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(tr("By category"), Modifier.padding(16.dp), subtitle = AccountsCopy.chartSubtitle(state.type, state.filters.preset, state.filters.range))
            if (summary == null || summary.byCategory.isEmpty()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        if (state.list is Loadable.Loading) tr("Loading…") else AccountsCopy.chartEmpty(state.type, state.filters.preset, state.filters.range),
                        style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted,
                    )
                    summary?.let { sm -> ExpenseStats.otherCurrencyNote(sm.otherCurrencies)?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted) } }
                }
            } else {
                val slices = summary.byCategory.map { ChartPoint(it.category.fullLabel(), it.total.toDouble(), it.category.color()) }
                Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    DonutChart(
                        slices, centerValue = ExpenseStats.compactMoney(summary.total, summary.currency), centerLabel = tr("{count, plural, one {# entry} other {# entries}}", "count" to summary.count),
                        description = "${AccountsCopy.categoryChartDescription(state.type)}: " + summary.byCategory.joinToString { "${it.category.fullLabel()} ${ExpenseRules.money(it.total, summary.currency)}" },
                    )
                    ChartLegend(summary.byCategory.map { "${it.category.fullLabel()} ${ExpenseRules.money(it.total, summary.currency)}" to it.category.color() })
                    ExpenseStats.otherCurrencyNote(summary.otherCurrencies)?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted) }
                }
            }
        }
    }
    val trendLocale = co.tay.app.core.i18n.I18n.formatLocale()
    if (summary != null && summary.byDay.isNotEmpty()) {
        TayCard(contentPadding = 0.dp) {
            Column {
                CardHeader(tr("Daily trend"), Modifier.padding(16.dp), subtitle = tr("{from} to {to}", "from" to range.from, "to" to range.to))
                val days = ExpenseStats.fillDays(summary.byDay, range)
                Box(Modifier.padding(16.dp)) {
                    TrendChart(
                        labels = days.map { runCatching { java.time.LocalDate.parse(it.date).let { d -> "${d.dayOfMonth} ${d.month.getDisplayName(java.time.format.TextStyle.SHORT, trendLocale)}" } }.getOrDefault(it.date) },
                        series = listOf(LineSeries(AccountsCopy.seriesName(state.type), if (state.type == EntryType.Income) TayTheme.colors.success else TayTheme.colors.brand, days.map { it.total.toDouble() })),
                        valueFormatter = { ExpenseRules.money(it, summary.currency) },
                        axisFormatter = { ExpenseStats.compactMoney(it, summary.currency) },
                        description = tr("{trendDescription} from {from} to {to}. Total {money}.", "trendDescription" to AccountsCopy.trendDescription(state.type), "from" to range.from, "to" to range.to, "money" to ExpenseRules.money(summary.total, summary.currency)),
                    )
                }
            }
        }
    }
    }
}

@Composable
private fun MemberTotals(state: ExpensesUiState) {
    val rows = state.summary?.byUser.orEmpty()
    val max = (rows.maxOfOrNull { it.total } ?: 1.0).coerceAtLeast(1.0)
    TayCard(contentPadding = 0.dp) {
        Column {
            CardHeader(tr("Per-member totals"), Modifier.padding(16.dp), subtitle = tr("For the selected range and filters"))
            if (rows.isEmpty()) EmptyState(AccountsCopy.noTeamInRange(state.type))
            else Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                rows.forEach { r ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(r.name, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text(tr("{count, plural, one {# entry} other {# entries}}", "count" to r.count), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted)
                            Text(AccountsCopy.money(state.type, r.total, state.summary?.currency ?: state.currency), style = MaterialTheme.typography.labelLarge, color = if (state.type == EntryType.Income) TayTheme.colors.success else TayTheme.colors.fg)
                        }
                        Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(TayTheme.colors.surface2)) {
                            Box(Modifier.fillMaxWidth((r.total / max).toFloat().coerceIn(0.02f, 1f)).height(8.dp).clip(RoundedCornerShape(4.dp)).background(if (state.type == EntryType.Income) TayTheme.colors.success else TayTheme.colors.brand))
                        }
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- list

@Composable
private fun DayGroup(day: String, items: List<Expense>, state: ExpensesUiState, onClick: (Expense) -> Unit) {
    val c = TayTheme.colors
    TayCard(contentPadding = 0.dp) {
        Column {
            Row(Modifier.fillMaxWidth().background(c.surface2).padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(ExpenseStats.dayLabel(day), style = MaterialTheme.typography.labelMedium, color = c.muted)
                Text(ExpenseStats.dayTotalText(items, state.currency, state.type), style = MaterialTheme.typography.labelMedium, color = c.muted)
            }
            items.forEachIndexed { i, e ->
                if (i > 0) TayDivider()
                ExpenseRow(e, state.team, editable = isEditable(e, state), onClick = { onClick(e) })
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ExpenseRow(e: Expense, team: Boolean, editable: Boolean, onClick: () -> Unit) {
    val c = TayTheme.colors
    Row(
        Modifier.fillMaxWidth().clickable(onClickLabel = tr("Show details for {description}", "description" to e.description), role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top,
    ) {
        CategoryIcon(e.category)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(e.description, style = MaterialTheme.typography.labelLarge, color = c.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (team && !e.userName.isNullOrBlank()) Text(e.userName.orEmpty(), style = MaterialTheme.typography.bodySmall, color = c.muted)
                Text(e.category.fullLabel(), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                e.merchant?.takeIf { it.isNotBlank() }?.let { Text("· $it", style = MaterialTheme.typography.bodySmall, color = c.subtle) }
                e.paymentMethod?.takeIf { it.isNotBlank() }?.let { Text("· $it", style = MaterialTheme.typography.bodySmall, color = c.subtle) }
            }
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                TayBadge(e.source.label())
                if (e.pendingSync) TayBadge(tr("Waiting to sync"), tone = Tone.Warning, icon = Lucide.CloudOff)
                if (e.taskId != null && !e.taskId!!.startsWith("local_")) TayBadge(tr("Linked task"), tone = Tone.Brand, icon = Lucide.Link2)
            }
        }
        Text(AccountsCopy.money(e.type, e.amount, e.currency), style = MaterialTheme.typography.labelLarge, color = if (e.type == EntryType.Income) c.success else c.fg)
    }
}

@Composable
private fun ExpenseSheet(e: Expense, canEdit: Boolean, onDismiss: () -> Unit, onEdit: () -> Unit, onDelete: () -> Unit, onOpenTask: (String) -> Unit) {
    val c = TayTheme.colors
    TayBottomSheet(onDismiss, title = e.description) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(AccountsCopy.money(e.type, e.amount, e.currency), style = MaterialTheme.typography.headlineMedium, color = if (e.type == EntryType.Income) c.success else c.fg)
            Text(tr("{category} · {day}", "category" to e.category.fullLabel(), "day" to ExpenseStats.dayLabel(e.spentOn)), style = MaterialTheme.typography.bodyMedium, color = c.muted)
            listOfNotNull(e.merchant?.takeIf { it.isNotBlank() }?.let { tr("{label}: {value}", "label" to AccountsCopy.partyLabel(e.type), "value" to it) }, e.paymentMethod?.takeIf { it.isNotBlank() }?.let { tr("{label}: {value}", "label" to AccountsCopy.methodLabel(e.type), "value" to tr(it)) }, tr("Added by: {label}", "label" to e.source.label()))
                .forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
            if (e.pendingSync) InfoBanner(tr("Waiting to sync. It will be saved when you're back online. You can delete it, but not edit it yet."), tone = Tone.Warning, icon = Lucide.CloudOff)
            e.taskId?.takeIf { !it.startsWith("local_") }?.let { id ->
                TayButton(tr("Open linked task"), { onOpenTask(id) }, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, leadingIcon = Lucide.Link2)
            }
            if (canEdit) {
                if (!e.pendingSync) TayButton(tr("Edit"), onEdit, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, leadingIcon = Lucide.Pencil)
                TayButton(tr("Delete"), onDelete, Modifier.fillMaxWidth(), variant = ButtonVariant.Danger, leadingIcon = Lucide.Trash2)
            }
        }
    }
}

// ---------------------------------------------------------------- manual form

@Composable
private fun ExpenseFormDialog(form: ExpenseForm, state: ExpensesUiState, a: ExpensesActions) {
    fun upd(field: String? = null, change: (ExpenseForm) -> ExpenseForm) = a.editForm(change, field)
    val taskOptions = state.linkableTasks.map { Option(it.id, if (it.number != null) "${it.number} · ${it.title}" else it.title) }.let { opts ->
        if (form.taskId.isNotBlank() && opts.none { it.value == form.taskId }) listOf(Option(form.taskId, tr("Linked task"))) + opts else opts
    }
    TayDialog(
        title = if (form.isEdit) AccountsCopy.editTitle(form.type) else AccountsCopy.addLabel(form.type),
        onDismiss = a.closeForm,
        confirmLabel = if (form.isEdit) tr("Save changes") else AccountsCopy.addLabel(form.type),
        onConfirm = a.submitForm, loading = form.busy,
        modifier = Modifier.padding(16.dp).widthIn(max = AppDimensions.FormMaxWidth),
    ) {
        if (!form.isEdit) Text(AccountsCopy.formIntro(form.type), style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
        TayTextField(
            form.amount, { v -> upd("amount") { it.copy(amount = v) } }, label = tr("Amount"), required = true, placeholder = "0",
            keyboardType = KeyboardType.Decimal, error = form.errors["amount"],
            trailing = { Text(ExpenseRules.currencySymbol(form.currency), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.muted) },
        )
        TayDropdown(EXPENSE_CURRENCIES.map { Option(it, it) }, form.currency, { v -> upd("currency") { it.copy(currency = v) } }, label = tr("Currency"), error = form.errors["currency"])
        TayDropdown(categoryOptions(form.type), form.category, { v -> upd("category") { it.copy(category = v) } }, label = tr("Category"), error = form.errors["category"])
        TayTextField(
            form.description, { v -> upd("description") { it.copy(description = v) } }, label = tr("Description"), required = true, maxLength = 200,
            placeholder = AccountsCopy.descriptionPlaceholder(form.type), error = form.errors["description"],
        )
        DateField(form.spentOn, { d -> upd("spentOn") { it.copy(spentOn = d) } }, label = AccountsCopy.dateLabel(form.type), required = true, clearable = false, maxDate = java.time.LocalDate.now(), error = form.errors["spentOn"])
        TayTextField(form.merchant, { v -> upd("merchant") { it.copy(merchant = v) } }, label = AccountsCopy.partyLabel(form.type), placeholder = tr("Optional"), maxLength = 120, error = form.errors["merchant"])
        TayDropdown(
            listOf(Option("", tr("Not specified"))) + PAYMENT_METHODS.map { Option(it, tr(it)) }, form.paymentMethod, { v -> upd { it.copy(paymentMethod = v) } }, label = AccountsCopy.methodLabel(form.type),
        )
        TayPickerField(
            options = taskOptions, selected = setOfNotNull(form.taskId.ifBlank { null }), onChange = { s -> upd("taskId") { it.copy(taskId = s.firstOrNull().orEmpty()) } },
            label = tr("Linked task"), placeholder = tr("None"), multi = false, error = form.errors["taskId"], hint = tr("Optional. Choose one of your open tasks."),
        )
    }
}

// ---------------------------------------------------------------- add income

/** Income has no voice / AI quick-add (those only produce expenses): one button opens the manual form. */
@Composable
private fun AddIncomeCard(onAdd: () -> Unit) {
    TayButton(AccountsCopy.addLabel(EntryType.Income), onAdd, Modifier.fillMaxWidth(), leadingIcon = Lucide.Plus)
}

// ---------------------------------------------------------------- quick add

data class QuickVoiceActions(
    val onMic: () -> Unit,
    val setLanguage: (String) -> Unit,
    val retry: () -> Unit,
    val dictateOnDevice: () -> Unit,
    val allowTranscription: () -> Unit,
    val dismissNotices: () -> Unit,
    val dismissIssue: () -> Unit,
    /** The card left the screen (view switch): stop any recording. */
    val leave: () -> Unit,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuickAddCard(
    state: QuickAddState,
    onText: (String) -> Unit,
    onParse: () -> Unit,
    onManual: () -> Unit,
    voice: QuickVoiceActions,
    onEdit: (String, ExpenseField?, (ExpenseDraft) -> ExpenseDraft) -> Unit,
    onRemove: (String) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
) {
    val c = TayTheme.colors
    val busy = state.busy != QuickBusy.None
    // Switching to an income or team view removes this card: never leave the microphone running behind it.
    androidx.compose.runtime.DisposableEffect(Unit) { onDispose { voice.leave() } }
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            TayTextField(
                value = if (state.dictating && state.interim.isNotBlank()) "${state.text} ${state.interim}".trim() else state.text,
                onValueChange = onText,
                placeholder = tr("e.g. Spent 450 on a cab to the client office"),
                maxLength = 500,
                enabled = !busy && !state.listening && !state.transcribing,
                imeAction = androidx.compose.ui.text.input.ImeAction.Done,
                onImeAction = onParse,
                trailing = if (state.micUsable) ({
                    TayIconButton(
                        if (state.listening) Lucide.Square else Lucide.Mic, if (state.listening) tr("Stop recording") else tr("Dictate an expense"), voice.onMic,
                        enabled = state.micEnabled || state.isActive, tint = if (state.listening) c.danger else c.muted,
                    )
                }) else null,
                modifier = Modifier.semantics { contentDescription = tr("Describe an expense") },
            )
            // Voice language: the same persisted choice as the Voice assistant and Settings, in one compact scrollable row.
            ChoiceChips(
                options = QuickVoice.languageOptions(state.language).map { Option(it, QuickVoice.chipLabel(it), enabled = !state.isActive && !state.transcribing) },
                selected = setOf(state.language), onToggle = voice.setLanguage, scrollable = true,
                modifier = Modifier.semantics { contentDescription = tr("Voice language") },
            )
            if (state.plan == VoiceMode.BlockedAutoOnDevice) {
                InfoBanner(VoicePlanner.AUTO_BLOCKED_MESSAGE, tone = Tone.Warning, icon = Lucide.CircleAlert)
                if (state.speechConfig?.enabled == true && state.online && state.speechConfig.consent.status != SpeechConsent.GRANTED) {
                    TayButton(tr("Allow voice transcription"), voice.allowTranscription, size = ButtonSize.Sm, variant = ButtonVariant.Secondary, leadingIcon = Lucide.Mic)
                }
            } else if (!state.micUsable) {
                InfoBanner(tr("Voice dictation isn't available on this device. Type instead."), tone = Tone.Warning, icon = Lucide.CircleAlert)
            }
            if (state.isRecording || state.transcribing) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
                    if (state.transcribing) {
                        androidx.compose.material3.CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp, color = c.brand)
                        Text(tr("Transcribing…"), style = MaterialTheme.typography.bodyMedium, color = c.fg)
                    } else {
                        Box(Modifier.size(8.dp).clip(androidx.compose.foundation.shape.CircleShape).background(c.danger))
                        Text(tr("Recording ") + TranscribeLogic.clockWithLimit(state.elapsedMs, WavFormat.MAX_DURATION_MS), style = MaterialTheme.typography.labelLarge, color = c.danger)
                    }
                }
            }
            state.recordingNotice?.let { InfoBanner(it, tone = Tone.Warning, icon = Lucide.Info) }
            state.transcribeNotice?.let { n ->
                InfoBanner(n.message, tone = if (n.canRetry) Tone.Warning else Tone.Danger, icon = Lucide.CircleAlert)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (n.canRetry && state.hasAudio) TayButton(tr("Retry"), voice.retry, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, enabled = !state.transcribing)
                    if (n.offerDictation) TayButton(tr("Dictate on this device instead"), voice.dictateOnDevice, variant = ButtonVariant.Secondary, size = ButtonSize.Sm, leadingIcon = Lucide.Mic)
                    TayButton(tr("Type instead"), voice.dismissNotices, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
                }
            }
            if (!state.transcribing) state.detectedLanguage?.let { TayBadge(tr("Detected: {shortLabel}", "shortLabel" to VoiceLanguages.shortLabel(it)), tone = Tone.Info) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton(tr("Add"), onParse, Modifier.weight(1f), loading = state.busy == QuickBusy.Parsing, enabled = !busy && !state.isActive && !state.transcribing, leadingIcon = Lucide.Plus)
                TayButton(tr("Manual entry"), onManual, Modifier.weight(1f), variant = ButtonVariant.Secondary, enabled = !busy, leadingIcon = Lucide.PencilLine)
            }
            Text(
                when {
                    state.dictating -> state.interim.ifBlank { tr("Listening…") }
                    state.isRecording -> tr("Recording. Tap the stop button when you're done.")
                    !state.online -> tr("You're offline. Built-in rules will read it and it will sync later.")
                    else -> tr("Type or dictate. The assistant fills in amount, category and date for you to confirm.") +
                        (QuickVoice.hint(state)?.let { " $it" } ?: "")
                },
                style = MaterialTheme.typography.bodySmall, color = if (state.listening) c.fg else c.subtle,
            )
            state.speechIssue?.let { issue ->
                InfoBanner(issue.message, tone = if (issue.fallbackToTyping) Tone.Danger else Tone.Warning, icon = Lucide.CircleAlert)
                if (issue.fallbackToTyping) TayButton(tr("Type instead"), voice.dismissIssue, variant = ButtonVariant.Ghost, size = ButtonSize.Sm)
            }
            state.message?.let { m ->
                InfoBanner(m, tone = Tone.Warning, action = if (state.parsed == null && state.text.isNotBlank()) ({ TayButton(tr("Enter manually"), onManual, size = ButtonSize.Sm, variant = ButtonVariant.Secondary) }) else null)
            }
            state.parsed?.let { p ->
                Column(Modifier.semantics { contentDescription = tr("Confirm expenses") }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(tr("Check and save"), style = MaterialTheme.typography.titleSmall, color = c.fg)
                        TayBadge(if (p.provider == "gemini") "Gemini" else tr("Basic extraction"), tone = if (p.provider == "gemini") Tone.Brand else Tone.Neutral)
                    }
                    Text(tr("Nothing is saved until you confirm"), style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    p.drafts.forEachIndexed { i, d ->
                        ExpenseDraftCard(
                            d, i, p.drafts.size, onEdit = { field, change -> onEdit(d.candidateId, field, change) },
                            mode = DraftCardMode.Remove, onRemove = { onRemove(d.candidateId) }, showErrors = state.showErrors, disabled = state.busy == QuickBusy.Saving,
                        )
                    }
                    val n = p.drafts.count { it.include }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton(tr("Cancel"), onCancel, Modifier.weight(1f), variant = ButtonVariant.Ghost, enabled = state.busy != QuickBusy.Saving)
                        TayButton(if (n == 1) tr("Save expense") else tr("Save {n} expenses", "n" to n), onSave, Modifier.weight(2f), loading = state.busy == QuickBusy.Saving, enabled = n > 0 && !busy)
                    }
                }
            }
        }
    }
}
