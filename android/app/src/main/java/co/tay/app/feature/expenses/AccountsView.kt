package co.tay.app.feature.expenses

import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.User
import co.tay.app.core.i18n.tr

/**
 * The four views of the Accounts page, in display order. Each one is a complete view of one type's history
 * (own entries or the whole team's). Team views are read-only and only some users can see them.
 */
enum class AccountsView(val type: EntryType, val team: Boolean) {
    MyExpenses(EntryType.Expense, false),
    MyIncome(EntryType.Income, false),
    TeamExpenses(EntryType.Expense, true),
    TeamIncome(EntryType.Income, true);

    val label: String get() = when (this) { MyExpenses -> tr("My expenses"); MyIncome -> tr("My income"); TeamExpenses -> tr("Team expenses"); TeamIncome -> tr("Team income") }

    /** Which side of the page this view belongs to. */
    val group: AccountsGroup get() = if (team) AccountsGroup.Organizational else AccountsGroup.Individual

    companion object {
        /** Same rule as the team expense view always had: business accounts with `expense.view_all` (it covers team income too). */
        fun canSeeTeam(user: User?): Boolean = user != null && user.isBusiness && user.can(Perm.EXPENSE_VIEW_ALL)

        /** The views [canTeam] users can pick from, in order. Everyone else has My expenses + My income only. */
        fun available(canTeam: Boolean): List<AccountsView> = if (canTeam) entries.toList() else entries.filter { !it.team }

        /** [requested] if the user may use it, otherwise the default (My expenses). */
        fun resolve(requested: AccountsView?, canTeam: Boolean): AccountsView = requested?.takeIf { it in available(canTeam) } ?: MyExpenses

        /** The views of one [group], in display order: expenses first, then income. */
        fun inGroup(group: AccountsGroup, canTeam: Boolean): List<AccountsView> = available(canTeam).filter { it.group == group }

        /** The view to show after switching to [group] from [current]: the same kind (expenses or income) on the other side. */
        fun switchedTo(current: AccountsView, group: AccountsGroup, canTeam: Boolean): AccountsView =
            inGroup(group, canTeam).firstOrNull { it.type == current.type } ?: inGroup(group, canTeam).firstOrNull() ?: current
    }
}

/**
 * The two sides of the Accounts page: your own entries (My expenses, My income) and the organisation's
 * (Team expenses, Team income). The Organizational side only exists for people who may see the team's accounts.
 */
enum class AccountsGroup {
    Individual, Organizational;

    val label: String get() = when (this) { Individual -> tr("Individual"); Organizational -> tr("Organizational") }
}

/** User-visible wording per entry type, in one place so the two kinds never drift apart. */
object AccountsCopy {
    val PAGE_TITLE: String get() = tr("Accounts")
    private fun inc(type: EntryType) = type == EntryType.Income

    fun exportLabel(type: EntryType) = if (inc(type)) tr("Export income as CSV") else tr("Export expense as CSV")
    fun addLabel(type: EntryType) = if (inc(type)) tr("Add income") else tr("Add expense")
    fun editTitle(type: EntryType) = if (inc(type)) tr("Edit income") else tr("Edit expense")
    fun totalLabel(type: EntryType) = if (inc(type)) tr("Total income") else tr("Total spent")
    fun dateLabel(type: EntryType) = if (inc(type)) tr("Received on") else tr("Date")
    fun partyLabel(type: EntryType) = if (inc(type)) tr("Source") else tr("Merchant")
    fun methodLabel(type: EntryType) = if (inc(type)) tr("Received via") else tr("Paid by")
    fun searchHint(type: EntryType) = if (inc(type)) tr("Search description or source") else tr("Search description or merchant")
    fun formIntro(type: EntryType) = if (inc(type)) tr("Log money you received. Only you can edit your entries.") else tr("Log something you spent. Only you can edit your entries.")
    fun descriptionPlaceholder(type: EntryType) = if (inc(type)) tr("e.g. October salary") else tr("e.g. Cab to the client office")
    fun descriptionRequired(type: EntryType) = if (inc(type)) tr("Describe the income") else tr("Add a short description")
    fun seriesName(type: EntryType) = if (inc(type)) tr("Received") else tr("Spent")
    fun chartSubtitle(type: EntryType, preset: DatePreset, range: DateRange) = when (preset) {
        DatePreset.Week -> if (inc(type)) tr("Income this week") else tr("Spending this week")
        DatePreset.Month -> if (inc(type)) tr("Income this month") else tr("Spending this month")
        DatePreset.Last30 -> if (inc(type)) tr("Income in the last 30 days") else tr("Spending in the last 30 days")
        DatePreset.Custom -> if (inc(type)) tr("Income from {from} to {to}", "from" to range.from, "to" to range.to) else tr("Spending from {from} to {to}", "from" to range.from, "to" to range.to)
    }
    fun trendDescription(type: EntryType) = if (inc(type)) tr("Daily income") else tr("Daily spending")
    fun categoryChartDescription(type: EntryType) = if (inc(type)) tr("Income by category") else tr("Spending by category")

    fun added(type: EntryType) = if (inc(type)) tr("Income added") else tr("Expense added")
    fun updated(type: EntryType) = if (inc(type)) tr("Income updated") else tr("Expense updated")
    fun deleted(type: EntryType) = if (inc(type)) tr("Income deleted") else tr("Expense deleted")
    fun savedOfflineBody(type: EntryType) = if (inc(type)) tr("The income will sync when you're back online.") else tr("The expense will sync when you're back online.")
    fun addFailed(type: EntryType) = if (inc(type)) tr("Couldn't add the income") else tr("Couldn't add the expense")
    fun updateFailed(type: EntryType) = if (inc(type)) tr("Couldn't update the income") else tr("Couldn't update the expense")
    fun deleteFailed(type: EntryType) = if (inc(type)) tr("Couldn't delete the income") else tr("Couldn't delete the expense")
    fun deleteTitle(type: EntryType) = if (inc(type)) tr("Delete this income entry?") else tr("Delete this expense?")
    fun shareTitle(type: EntryType) = if (inc(type)) tr("Income") else tr("Expenses")

    fun offlineBanner(type: EntryType) = if (inc(type)) tr("You're offline. Showing income saved on this device.") else tr("You're offline. Showing expenses saved on this device.")
    fun teamReadOnly(type: EntryType) =
        if (inc(type)) tr("Team view is read-only. Only the person who logged an income entry can change it.") else tr("Team view is read-only. Only the person who logged an expense can change it.")
    fun teamEmptyBody(type: EntryType) = if (inc(type)) tr("Nobody in the team has recorded income for these filters.") else tr("Nobody in the team has logged expenses for these filters.")
    fun noTeamInRange(type: EntryType) = if (inc(type)) tr("No team income in this range") else tr("No team expenses in this range")
    fun emptyTitle(type: EntryType, hasFilters: Boolean, preset: DatePreset, range: DateRange): String = when {
        hasFilters -> if (inc(type)) tr("No income match") else tr("No expenses match")
        inc(type) -> tr("No income recorded yet")
        else -> when (preset) {
            DatePreset.Week -> tr("No expenses this week")
            DatePreset.Month -> tr("No expenses this month")
            DatePreset.Last30 -> tr("No expenses in the last 30 days")
            DatePreset.Custom -> tr("No expenses from {from} to {to}", "from" to range.from, "to" to range.to)
        }
    }
    fun emptyBody(type: EntryType, team: Boolean): String = when {
        team -> teamEmptyBody(type)
        inc(type) -> tr("Use “Add income” to record money you received, such as salary or a client payment.")
        else -> tr("Type something like “Spent 450 on a cab” above, or use the voice assistant.")
    }
    fun chartEmpty(type: EntryType, preset: DatePreset, range: DateRange) = when (preset) {
        DatePreset.Week -> if (inc(type)) tr("No income this week.") else tr("No expenses this week.")
        DatePreset.Month -> if (inc(type)) tr("No income this month.") else tr("No expenses this month.")
        DatePreset.Last30 -> if (inc(type)) tr("No income in the last 30 days.") else tr("No expenses in the last 30 days.")
        DatePreset.Custom -> if (inc(type)) tr("No income from {from} to {to}.", "from" to range.from, "to" to range.to) else tr("No expenses from {from} to {to}.", "from" to range.from, "to" to range.to)
    }
    val INCOME_UNAVAILABLE_BODY: String get() = tr("Your expenses are not affected. Ask your administrator to update the server, then pull to refresh.")

    /** `₹450` for an expense, `+₹450` for income (the sign also carries the meaning for people who can't see colour). */
    fun money(type: EntryType, amount: Double, currency: String): String = (if (inc(type) && amount > 0) "+" else "") + Format.money(amount, currency)
}
