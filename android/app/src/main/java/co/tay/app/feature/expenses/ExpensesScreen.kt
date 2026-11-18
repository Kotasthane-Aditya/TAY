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
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.lifecycle.viewmodel.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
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
import co.tay.app.core.voice.rememberMicPermission
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import com.composables.icons.lucide.CloudOff
import com.composables.icons.lucide.Download
import com.composables.icons.lucide.Link2
import com.composables.icons.lucide.Lucide
import com.composables.icons.lucide.Mic
import com.composables.icons.lucide.Pencil
import com.composables.icons.lucide.PencilLine
import com.composables.icons.lucide.Plus
import com.composables.icons.lucide.Square
import com.composables.icons.lucide.Trash2
import com.composables.icons.lucide.Wallet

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
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { quickVm.stopListening() }

    val mic = rememberMicPermission()
    MicPermissionDialogs(mic)

    ExpensesContent(
        state = state,
        quickAdd = {
            QuickAddCard(
                state = quick,
                onText = quickVm::setText,
                onParse = quickVm::parse,
                onManual = { vm.openNew(quick.text.trim()) },
                onMic = { if (quick.listening) quickVm.stopListening() else mic.ensure { quickVm.startListening() } },
                onEdit = quickVm::edit,
                onRemove = quickVm::remove,
                onSave = quickVm::save,
                onCancel = quickVm::cancelParsed,
            )
        },
        actions = ExpensesActions(
            setScope = vm::setScope, setPreset = vm::setPreset, setCustomFrom = vm::setCustomFrom, setCustomTo = vm::setCustomTo,
            setCategories = vm::setCategories, setMembers = vm::setMembers, setQuery = vm::setQuery, clearFilters = vm::clearFilters,
            refresh = vm::refresh, export = vm::exportCsv, edit = vm::openEdit, askDelete = vm::askDelete, openTask = onOpenTask,
            confirmDelete = vm::confirmDelete, cancelDelete = vm::cancelDelete, closeForm = vm::closeForm,
            editForm = vm::editForm, submitForm = vm::submitForm,
        ),
    )
}

data class ExpensesActions(
    val setScope: (ExpenseScope) -> Unit,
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
        title = "Expenses",
        actions = { TayIconButton(Lucide.Download, "Export CSV", actions.export, enabled = state.items.isNotEmpty() && !state.exporting) },
    ) { padding ->
        ContentWidth {
            PullRefreshBox(refreshing = (state.list as? Loadable.Content)?.refreshing == true, onRefresh = actions.refresh) {
                LazyColumn(
                    Modifier.fillMaxWidth().imePadding(),
                    contentPadding = PaddingValues(start = AppDimensions.gutter, end = AppDimensions.gutter, top = padding.calculateTopPadding() + 4.dp, bottom = padding.calculateBottomPadding() + 24.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    item {
                        Text("Your rough book: just say or type what you spent.", style = MaterialTheme.typography.bodyMedium, color = c.muted)
                    }
                    if (state.canTeam) item {
                        ChoiceChips(
                            options = listOf(Option(ExpenseScope.Mine, "My expenses"), Option(ExpenseScope.Team, "Team")),
                            selected = setOf(f.scope), onToggle = actions.setScope,
                        )
                    }
                    if (!state.team) item { quickAdd() }
                    else item { InfoBanner("Team view is read-only. Only the person who logged an expense can change it.") }

                    if ((state.list as? Loadable.Content)?.fromCache == true) item {
                        InfoBanner("You're offline. Showing expenses saved on this device.", tone = Tone.Warning, icon = Lucide.CloudOff)
                    }
                    item { SummaryCards(state) }
                    item { FiltersCard(state, actions) }
                    item { ChartsSection(state) }
                    if (state.team) item { MemberTotals(state) }

                    item {
                        val items = state.items
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.Bottom) {
                            SectionTitle(if (state.team) "Team entries" else "Entries")
                            if (state.list is Loadable.Content) {
                                Text(
                                    "${items.size} entr${if (items.size == 1) "y" else "ies"} · ${ExpenseRules.money(ExpenseStats.sum(items), state.currency)}" +
                                        if (items.map { it.currency }.toSet().size > 1) " (mixed currencies)" else "",
                                    style = MaterialTheme.typography.bodySmall, color = c.muted,
                                )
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
                                        title = if (f.hasFilters) "No expenses match" else "No expenses ${presetPhrase(state)}",
                                        body = if (state.team) "Nobody in the team has logged expenses for these filters."
                                        else "Type something like “Spent 450 on a cab” above, or use the voice assistant.",
                                        action = if (f.hasFilters) ({ TayButton("Clear filters", actions.clearFilters, variant = ButtonVariant.Secondary) }) else null,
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
            title = "Delete this expense?", confirmLabel = "Delete", destructive = true, loading = state.deleteBusy,
            message = "“${e.description}” (${ExpenseRules.money(e.amount, e.currency)}) will be removed permanently.",
            onConfirm = actions.confirmDelete, onDismiss = actions.cancelDelete,
        )
    }
}

private fun isEditable(e: Expense, state: ExpensesUiState) = !state.team && e.userId == state.userId

private fun presetPhrase(state: ExpensesUiState): String {
    val r = state.filters.range
    return when (state.filters.preset) {
        DatePreset.Week -> "this week"
        DatePreset.Month -> "this month"
        DatePreset.Last30 -> "in the last 30 days"
        DatePreset.Custom -> "from ${r.from} to ${r.to}"
    }
}

// ---------------------------------------------------------------- summary & filters

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SummaryCards(state: ExpensesUiState) {
    val cards = state.cards
    if (cards == null) {
        Skeleton(Modifier.fillMaxWidth(), height = 80.dp)
        return
    }
    fun cap(p: PeriodTotal) = "${p.count} entr${if (p.count == 1) "y" else "ies"}"
    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        StatTile("Today", ExpenseRules.money(cards.today.total, state.currency), Modifier.weight(1f).widthIn(min = 140.dp), Tone.Brand, cap(cards.today))
        StatTile("This week", ExpenseRules.money(cards.week.total, state.currency), Modifier.weight(1f).widthIn(min = 140.dp), caption = cap(cards.week))
        StatTile("This month", ExpenseRules.money(cards.month.total, state.currency), Modifier.weight(1f).widthIn(min = 140.dp), caption = cap(cards.month))
    }
}

@Composable
private fun FiltersCard(state: ExpensesUiState, a: ExpensesActions) {
    val f = state.filters
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ChoiceChips(
                options = DatePreset.entries.map { Option(it, it.label) }, selected = setOf(f.preset), onToggle = a.setPreset,
                modifier = Modifier.semantics { contentDescription = "Date range" },
            )
            if (f.preset == DatePreset.Custom) {
                DateField(f.customFrom, a.setCustomFrom, label = "From", maxDate = f.customTo ?: java.time.LocalDate.now(),
                    error = if (f.customInvalid) "Start must be before the end" else null)
                DateField(f.customTo, a.setCustomTo, label = "To", minDate = f.customFrom, maxDate = java.time.LocalDate.now())
            }
            SearchField(f.query, a.setQuery, placeholder = "Search description or merchant")
            TayPickerField(
                options = EXPENSE_CATEGORY_OPTIONS, selected = f.categories, onChange = a.setCategories,
                label = "Categories", placeholder = "All categories", sheetTitle = "Categories",
            )
            if (state.team) {
                TayPickerField(
                    options = state.people.map { Option(it.id, it.name) }, selected = f.members, onChange = a.setMembers,
                    label = "Members", placeholder = "Everyone", sheetTitle = "Members",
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
            CardHeader("By category", Modifier.padding(16.dp), subtitle = "Spending ${presetPhrase(state)}")
            if (summary == null || summary.byCategory.isEmpty()) {
                Text(
                    if (state.list is Loadable.Loading) "Loading…" else "No expenses ${presetPhrase(state)}.",
                    Modifier.padding(16.dp), style = MaterialTheme.typography.bodyMedium, color = TayTheme.colors.muted,
                )
            } else {
                val slices = summary.byCategory.map { ChartPoint(it.category.fullLabel(), it.total.toFloat(), it.category.color()) }
                Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    DonutChart(
                        slices, centerValue = ExpenseStats.compactMoney(summary.total, summary.currency), centerLabel = "${summary.count} entries",
                        description = "Spending by category: " + summary.byCategory.joinToString { "${it.category.fullLabel()} ${ExpenseRules.money(it.total, summary.currency)}" },
                    )
                    ChartLegend(summary.byCategory.map { "${it.category.fullLabel()} ${ExpenseRules.money(it.total, summary.currency)}" to it.category.color() })
                }
            }
        }
    }
    val trendLocale = androidx.compose.ui.platform.LocalConfiguration.current.locales[0]
    if (summary != null && summary.byDay.isNotEmpty()) {
        TayCard(contentPadding = 0.dp) {
            Column {
                CardHeader("Daily trend", Modifier.padding(16.dp), subtitle = "${range.from} to ${range.to}")
                val days = ExpenseStats.fillDays(summary.byDay, range)
                Box(Modifier.padding(16.dp)) {
                    TrendChart(
                        labels = days.map { runCatching { java.time.LocalDate.parse(it.date).let { d -> "${d.dayOfMonth} ${d.month.getDisplayName(java.time.format.TextStyle.SHORT, trendLocale)}" } }.getOrDefault(it.date) },
                        series = listOf(LineSeries("Spent", TayTheme.colors.brand, days.map { it.total.toFloat() })),
                        valueFormatter = { ExpenseStats.compactMoney(it.toDouble(), summary.currency) },
                        description = "Daily spending from ${range.from} to ${range.to}. Total ${ExpenseRules.money(summary.total, summary.currency)}.",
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
            CardHeader("Per-member totals", Modifier.padding(16.dp), subtitle = "For the selected range and filters")
            if (rows.isEmpty()) EmptyState("No team expenses in this range")
            else Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                rows.forEach { r ->
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(r.name, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.fg, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Text("${r.count} entr${if (r.count == 1) "y" else "ies"}", style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.muted)
                            Text(ExpenseRules.money(r.total, state.summary?.currency ?: state.currency), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.fg)
                        }
                        Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)).background(TayTheme.colors.surface2)) {
                            Box(Modifier.fillMaxWidth((r.total / max).toFloat().coerceIn(0.02f, 1f)).height(8.dp).clip(RoundedCornerShape(4.dp)).background(TayTheme.colors.brand))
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
                Text(ExpenseRules.money(ExpenseStats.sum(items), state.currency), style = MaterialTheme.typography.labelMedium, color = c.muted)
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
        Modifier.fillMaxWidth().clickable(onClickLabel = "Show details for ${e.description}", role = Role.Button, onClick = onClick)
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
                if (e.pendingSync) TayBadge("Waiting to sync", tone = Tone.Warning, icon = Lucide.CloudOff)
                if (e.taskId != null && !e.taskId!!.startsWith("local_")) TayBadge("Linked task", tone = Tone.Brand, icon = Lucide.Link2)
            }
        }
        Text(ExpenseRules.money(e.amount, e.currency), style = MaterialTheme.typography.labelLarge, color = c.fg)
    }
}

@Composable
private fun ExpenseSheet(e: Expense, canEdit: Boolean, onDismiss: () -> Unit, onEdit: () -> Unit, onDelete: () -> Unit, onOpenTask: (String) -> Unit) {
    val c = TayTheme.colors
    TayBottomSheet(onDismiss, title = e.description) {
        Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(ExpenseRules.money(e.amount, e.currency), style = MaterialTheme.typography.headlineMedium, color = c.fg)
            Text("${e.category.fullLabel()} · ${ExpenseStats.dayLabel(e.spentOn)}", style = MaterialTheme.typography.bodyMedium, color = c.muted)
            listOfNotNull(e.merchant?.takeIf { it.isNotBlank() }?.let { "Merchant: $it" }, e.paymentMethod?.takeIf { it.isNotBlank() }?.let { "Paid by: $it" }, "Added by: ${e.source.label()}")
                .forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = c.subtle) }
            if (e.pendingSync) InfoBanner("Waiting to sync. It will be saved when you're back online. You can delete it, but not edit it yet.", tone = Tone.Warning, icon = Lucide.CloudOff)
            e.taskId?.takeIf { !it.startsWith("local_") }?.let { id ->
                TayButton("Open linked task", { onOpenTask(id) }, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, leadingIcon = Lucide.Link2)
            }
            if (canEdit) {
                if (!e.pendingSync) TayButton("Edit", onEdit, Modifier.fillMaxWidth(), variant = ButtonVariant.Secondary, leadingIcon = Lucide.Pencil)
                TayButton("Delete", onDelete, Modifier.fillMaxWidth(), variant = ButtonVariant.Danger, leadingIcon = Lucide.Trash2)
            }
        }
    }
}

// ---------------------------------------------------------------- manual form

@Composable
private fun ExpenseFormDialog(form: ExpenseForm, state: ExpensesUiState, a: ExpensesActions) {
    fun upd(field: String? = null, change: (ExpenseForm) -> ExpenseForm) = a.editForm(change, field)
    val taskOptions = state.linkableTasks.map { Option(it.id, if (it.number != null) "${it.number} · ${it.title}" else it.title) }.let { opts ->
        if (form.taskId.isNotBlank() && opts.none { it.value == form.taskId }) listOf(Option(form.taskId, "Linked task")) + opts else opts
    }
    TayDialog(
        title = if (form.isEdit) "Edit expense" else "Add expense",
        onDismiss = a.closeForm,
        confirmLabel = if (form.isEdit) "Save changes" else "Add expense",
        onConfirm = a.submitForm, loading = form.busy,
        modifier = Modifier.padding(16.dp).widthIn(max = AppDimensions.FormMaxWidth),
    ) {
        if (!form.isEdit) Text("Log something you spent. Only you can edit your entries.", style = MaterialTheme.typography.bodySmall, color = TayTheme.colors.subtle)
        TayTextField(
            form.amount, { v -> upd("amount") { it.copy(amount = v) } }, label = "Amount", required = true, placeholder = "0",
            keyboardType = KeyboardType.Decimal, error = form.errors["amount"],
            trailing = { Text(ExpenseRules.currencySymbol(form.currency), style = MaterialTheme.typography.labelLarge, color = TayTheme.colors.muted) },
        )
        TayDropdown(EXPENSE_CURRENCIES.map { Option(it, it) }, form.currency, { v -> upd("currency") { it.copy(currency = v) } }, label = "Currency", error = form.errors["currency"])
        TayDropdown(EXPENSE_CATEGORY_OPTIONS, form.category, { v -> upd("category") { it.copy(category = v) } }, label = "Category", error = form.errors["category"])
        TayTextField(
            form.description, { v -> upd("description") { it.copy(description = v) } }, label = "Description", required = true, maxLength = 200,
            placeholder = "e.g. Cab to the client office", error = form.errors["description"],
        )
        DateField(form.spentOn, { d -> upd("spentOn") { it.copy(spentOn = d) } }, label = "Date", required = true, clearable = false, maxDate = java.time.LocalDate.now(), error = form.errors["spentOn"])
        TayTextField(form.merchant, { v -> upd("merchant") { it.copy(merchant = v) } }, label = "Merchant", placeholder = "Optional", maxLength = 120, error = form.errors["merchant"])
        TayDropdown(
            listOf(Option("", "Not specified")) + PAYMENT_METHODS.map { Option(it, it) }, form.paymentMethod, { v -> upd { it.copy(paymentMethod = v) } }, label = "Paid by",
        )
        TayPickerField(
            options = taskOptions, selected = setOfNotNull(form.taskId.ifBlank { null }), onChange = { s -> upd("taskId") { it.copy(taskId = s.firstOrNull().orEmpty()) } },
            label = "Linked task", placeholder = "None", multi = false, error = form.errors["taskId"], hint = "Optional. Choose one of your open tasks.",
        )
    }
}

// ---------------------------------------------------------------- quick add

@Composable
private fun QuickAddCard(
    state: QuickAddState,
    onText: (String) -> Unit,
    onParse: () -> Unit,
    onManual: () -> Unit,
    onMic: () -> Unit,
    onEdit: (String, ExpenseField?, (ExpenseDraft) -> ExpenseDraft) -> Unit,
    onRemove: (String) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
) {
    val c = TayTheme.colors
    val busy = state.busy != QuickBusy.None
    TayCard {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            TayTextField(
                value = if (state.listening && state.interim.isNotBlank()) "${state.text} ${state.interim}".trim() else state.text,
                onValueChange = onText,
                placeholder = "e.g. Spent 450 on a cab to the client office",
                maxLength = 500,
                enabled = !busy && !state.listening,
                imeAction = androidx.compose.ui.text.input.ImeAction.Done,
                onImeAction = onParse,
                trailing = if (state.speechAvailable) ({
                    TayIconButton(
                        if (state.listening) Lucide.Square else Lucide.Mic, if (state.listening) "Stop dictation" else "Dictate an expense", onMic,
                        enabled = !busy, tint = if (state.listening) c.danger else c.muted,
                    )
                }) else null,
                modifier = Modifier.semantics { contentDescription = "Describe an expense" },
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                TayButton("Add", onParse, Modifier.weight(1f), loading = state.busy == QuickBusy.Parsing, enabled = !busy && !state.listening, leadingIcon = Lucide.Plus)
                TayButton("Manual entry", onManual, Modifier.weight(1f), variant = ButtonVariant.Secondary, enabled = !busy, leadingIcon = Lucide.PencilLine)
            }
            Text(
                when {
                    state.listening -> state.interim.ifBlank { "Listening…" }
                    state.online -> "Type or dictate. The assistant fills in amount, category and date for you to confirm."
                    else -> "You're offline. Built-in rules will read it and it will sync later."
                },
                style = MaterialTheme.typography.bodySmall, color = if (state.listening) c.fg else c.subtle,
            )
            state.speechIssue?.let { Text(it.message, style = MaterialTheme.typography.bodySmall, color = c.warning) }
            state.message?.let { m ->
                InfoBanner(m, tone = Tone.Warning, action = if (state.parsed == null && state.text.isNotBlank()) ({ TayButton("Enter manually", onManual, size = ButtonSize.Sm, variant = ButtonVariant.Secondary) }) else null)
            }
            state.parsed?.let { p ->
                Column(Modifier.semantics { contentDescription = "Confirm expenses" }, verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Check and save", style = MaterialTheme.typography.titleSmall, color = c.fg)
                        TayBadge(if (p.provider == "gemini") "Gemini" else "Basic extraction", tone = if (p.provider == "gemini") Tone.Brand else Tone.Neutral)
                    }
                    Text("Nothing is saved until you confirm", style = MaterialTheme.typography.bodySmall, color = c.subtle)
                    p.drafts.forEachIndexed { i, d ->
                        ExpenseDraftCard(
                            d, i, p.drafts.size, onEdit = { field, change -> onEdit(d.candidateId, field, change) },
                            mode = DraftCardMode.Remove, onRemove = { onRemove(d.candidateId) }, showErrors = state.showErrors, disabled = state.busy == QuickBusy.Saving,
                        )
                    }
                    val n = p.drafts.count { it.include }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TayButton("Cancel", onCancel, Modifier.weight(1f), variant = ButtonVariant.Ghost, enabled = state.busy != QuickBusy.Saving)
                        TayButton(if (n == 1) "Save expense" else "Save $n expenses", onSave, Modifier.weight(2f), loading = state.busy == QuickBusy.Saving, enabled = n > 0 && !busy)
                    }
                }
            }
        }
    }
}
