package co.tay.app.feature.expenses

import co.tay.app.core.utilities.Format
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Perm
import co.tay.app.domain.model.User

/**
 * The four views of the Accounts page, in display order. Each one is a complete view of one type's history
 * (own entries or the whole team's). Team views are read-only and only some users can see them.
 */
enum class AccountsView(val type: EntryType, val team: Boolean, val label: String) {
    MyExpenses(EntryType.Expense, false, "My expenses"),
    MyIncome(EntryType.Income, false, "My income"),
    TeamExpenses(EntryType.Expense, true, "Team expenses"),
    TeamIncome(EntryType.Income, true, "Team income");

    companion object {
        /** Same rule as the team expense view always had: business accounts with `expense.view_all` (it covers team income too). */
        fun canSeeTeam(user: User?): Boolean = user != null && user.isBusiness && user.can(Perm.EXPENSE_VIEW_ALL)

        /** The views [canTeam] users can pick from, in order. Everyone else has My expenses + My income only. */
        fun available(canTeam: Boolean): List<AccountsView> = if (canTeam) entries.toList() else entries.filter { !it.team }

        /** [requested] if the user may use it, otherwise the default (My expenses). */
        fun resolve(requested: AccountsView?, canTeam: Boolean): AccountsView = requested?.takeIf { it in available(canTeam) } ?: MyExpenses
    }
}

/** User-visible wording per entry type, in one place so the two kinds never drift apart. */
object AccountsCopy {
    const val PAGE_TITLE = "Accounts"
    private fun inc(type: EntryType) = type == EntryType.Income

    fun noun(type: EntryType) = if (inc(type)) "income" else "expense"
    fun nounPlural(type: EntryType) = if (inc(type)) "income" else "expenses"
    fun addLabel(type: EntryType) = if (inc(type)) "Add income" else "Add expense"
    fun editTitle(type: EntryType) = if (inc(type)) "Edit income" else "Edit expense"
    fun totalLabel(type: EntryType) = if (inc(type)) "Total income" else "Total spent"
    fun dateLabel(type: EntryType) = if (inc(type)) "Received on" else "Date"
    fun partyLabel(type: EntryType) = if (inc(type)) "Source" else "Merchant"
    fun methodLabel(type: EntryType) = if (inc(type)) "Received via" else "Paid by"
    fun searchHint(type: EntryType) = if (inc(type)) "Search description or source" else "Search description or merchant"
    fun formIntro(type: EntryType) = if (inc(type)) "Log money you received. Only you can edit your entries." else "Log something you spent. Only you can edit your entries."
    fun descriptionPlaceholder(type: EntryType) = if (inc(type)) "e.g. October salary" else "e.g. Cab to the client office"
    fun descriptionRequired(type: EntryType) = if (inc(type)) "Describe the income" else "Add a short description"
    fun seriesName(type: EntryType) = if (inc(type)) "Received" else "Spent"
    fun chartSubtitle(type: EntryType, phrase: String) = if (inc(type)) "Income $phrase" else "Spending $phrase"
    fun trendDescription(type: EntryType) = if (inc(type)) "Daily income" else "Daily spending"
    fun categoryChartDescription(type: EntryType) = if (inc(type)) "Income by category" else "Spending by category"

    fun added(type: EntryType) = if (inc(type)) "Income added" else "Expense added"
    fun updated(type: EntryType) = if (inc(type)) "Income updated" else "Expense updated"
    fun deleted(type: EntryType) = if (inc(type)) "Income deleted" else "Expense deleted"
    fun savedOfflineBody(type: EntryType) = "The ${noun(type)} will sync when you're back online."
    fun addFailed(type: EntryType) = if (inc(type)) "Couldn't add the income" else "Couldn't add the expense"
    fun updateFailed(type: EntryType) = if (inc(type)) "Couldn't update the income" else "Couldn't update the expense"
    fun deleteFailed(type: EntryType) = if (inc(type)) "Couldn't delete the income" else "Couldn't delete the expense"
    fun deleteTitle(type: EntryType) = if (inc(type)) "Delete this income entry?" else "Delete this expense?"
    fun shareTitle(type: EntryType) = if (inc(type)) "Income" else "Expenses"

    fun offlineBanner(type: EntryType) = "You're offline. Showing ${nounPlural(type)} saved on this device."
    fun teamReadOnly(type: EntryType) = "Team view is read-only. Only the person who logged ${if (inc(type)) "an income entry" else "an expense"} can change it."
    fun teamEmptyBody(type: EntryType) = if (inc(type)) "Nobody in the team has recorded income for these filters." else "Nobody in the team has logged expenses for these filters."
    fun noTeamInRange(type: EntryType) = "No team ${nounPlural(type)} in this range"
    fun emptyTitle(type: EntryType, hasFilters: Boolean, phrase: String): String = when {
        hasFilters -> "No ${nounPlural(type)} match"
        inc(type) -> "No income recorded yet"
        else -> "No expenses $phrase"
    }
    fun emptyBody(type: EntryType, team: Boolean): String = when {
        team -> teamEmptyBody(type)
        inc(type) -> "Use “Add income” to record money you received, such as salary or a client payment."
        else -> "Type something like “Spent 450 on a cab” above, or use the voice assistant."
    }
    fun chartEmpty(type: EntryType, phrase: String) = "No ${nounPlural(type)} $phrase."
    const val INCOME_UNAVAILABLE_BODY = "Your expenses are not affected. Ask your administrator to update the server, then pull to refresh."

    /** `₹450` for an expense, `+₹450` for income (the sign also carries the meaning for people who can't see colour). */
    fun money(type: EntryType, amount: Double, currency: String): String = (if (inc(type) && amount > 0) "+" else "") + Format.money(amount, currency)
}
