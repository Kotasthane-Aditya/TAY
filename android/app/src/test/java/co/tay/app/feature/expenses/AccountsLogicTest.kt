package co.tay.app.feature.expenses

import co.tay.app.core.common.ApiError
import co.tay.app.core.network.TayJson
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Perm
import co.tay.app.feature.tasks.user
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** Pure rules of the Accounts page: views and who sees them, categories per type, wording, forms, CSV. */
class AccountsLogicTest {
    private val income = Expense(id = "i1", type = EntryType.Income, userId = "u1", userName = "Anita", amount = 45000.0, category = ExpenseCategory.Salary, description = "October salary", spentOn = "2026-11-01")

    // ---- views and permissions

    @Test fun fourViewsInTheAgreedOrder() {
        assertEquals(listOf("My expenses", "My income", "Team expenses", "Team income"), AccountsView.entries.map { it.label })
        assertEquals(listOf(EntryType.Expense, EntryType.Income, EntryType.Expense, EntryType.Income), AccountsView.entries.map { it.type })
        assertEquals(listOf(false, false, true, true), AccountsView.entries.map { it.team })
    }

    @Test fun teamViewsOnlyForBusinessUsersWithTheViewAllPermission() {
        assertTrue(AccountsView.canSeeTeam(user(perms = listOf(Perm.EXPENSE_VIEW_ALL), business = true)))
        assertFalse("an employee without the permission", AccountsView.canSeeTeam(user(perms = emptyList(), business = true)))
        assertFalse("individual accounts never have a team", AccountsView.canSeeTeam(user(perms = listOf(Perm.EXPENSE_VIEW_ALL), business = false)))
        assertFalse(AccountsView.canSeeTeam(null))
    }

    @Test fun everyoneElseSeesMyExpensesAndMyIncomeOnly() {
        assertEquals(listOf(AccountsView.MyExpenses, AccountsView.MyIncome), AccountsView.available(canTeam = false))
        assertEquals(AccountsView.entries.toList(), AccountsView.available(canTeam = true))
    }

    @Test fun anUnavailableViewFallsBackToMyExpenses() {
        assertEquals(AccountsView.MyExpenses, AccountsView.resolve(null, canTeam = true))
        assertEquals(AccountsView.MyExpenses, AccountsView.resolve(AccountsView.TeamIncome, canTeam = false))
        assertEquals(AccountsView.TeamIncome, AccountsView.resolve(AccountsView.TeamIncome, canTeam = true))
        assertEquals(AccountsView.MyIncome, AccountsView.resolve(AccountsView.MyIncome, canTeam = false))
        assertEquals("default view", AccountsView.MyExpenses, ExpenseFilters().view)
    }

    // ---- categories never mix

    @Test fun expenseAndIncomeCategoriesAreSeparateExceptOther() {
        val expense = ExpenseCategory.forType(EntryType.Expense)
        val inc = ExpenseCategory.forType(EntryType.Income)
        assertEquals(listOf("travel", "food", "fuel", "office", "utilities", "client", "medical", "shopping", "other"), expense.map { it.wire })
        assertEquals(listOf("salary", "business", "freelance", "investment", "refund", "gift", "other"), inc.map { it.wire })
        assertEquals(setOf(ExpenseCategory.Other), expense.intersect(inc.toSet()))
        assertEquals(ExpenseCategory.entries.toSet(), (expense + inc).toSet())
    }

    @Test fun pickersAndFiltersOfOneTypeNeverOfferTheOther() {
        val expenseOptions = categoryOptions(EntryType.Expense).map { it.value }
        val incomeOptions = categoryOptions(EntryType.Income).map { it.value }
        assertTrue(expenseOptions.none { it in listOf(ExpenseCategory.Salary, ExpenseCategory.Gift, ExpenseCategory.Freelance, ExpenseCategory.Investment, ExpenseCategory.Refund, ExpenseCategory.Business) })
        assertTrue(incomeOptions.none { it in listOf(ExpenseCategory.Travel, ExpenseCategory.Food, ExpenseCategory.Shopping, ExpenseCategory.Medical) })
        assertEquals("draft cards (voice / quick add) are expenses only", expenseOptions, EXPENSE_CATEGORY_OPTIONS.map { it.value })
        assertTrue(ExpenseCategory.Salary.isValidFor(EntryType.Income)); assertFalse(ExpenseCategory.Salary.isValidFor(EntryType.Expense))
        assertTrue(ExpenseCategory.Other.isValidFor(EntryType.Expense) && ExpenseCategory.Other.isValidFor(EntryType.Income))
        assertEquals(ExpenseCategory.entries.size, ExpenseCategory.entries.map { it.fullLabel() }.toSet().size) // every category has its own label
    }

    // ---- wording

    @Test fun wordingFollowsTheType() {
        assertEquals("Accounts", AccountsCopy.PAGE_TITLE)
        assertEquals("Add expense", AccountsCopy.addLabel(EntryType.Expense)); assertEquals("Add income", AccountsCopy.addLabel(EntryType.Income))
        assertEquals("Total spent", AccountsCopy.totalLabel(EntryType.Expense)); assertEquals("Total income", AccountsCopy.totalLabel(EntryType.Income))
        assertEquals("Date", AccountsCopy.dateLabel(EntryType.Expense)); assertEquals("Received on", AccountsCopy.dateLabel(EntryType.Income))
        assertEquals("No income recorded yet", AccountsCopy.emptyTitle(EntryType.Income, hasFilters = false, preset = DatePreset.Month, range = DateRange(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31))))
        assertEquals("No expenses this month", AccountsCopy.emptyTitle(EntryType.Expense, hasFilters = false, preset = DatePreset.Month, range = DateRange(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31))))
        assertEquals("No income match", AccountsCopy.emptyTitle(EntryType.Income, hasFilters = true, preset = DatePreset.Month, range = DateRange(LocalDate.of(2026, 10, 1), LocalDate.of(2026, 10, 31))))
        assertEquals("Income deleted", AccountsCopy.deleted(EntryType.Income))
        assertEquals("Describe the income", AccountsCopy.descriptionRequired(EntryType.Income))
    }

    @Test fun incomeIsSignedAndNeverLooksLikeSpend() {
        assertTrue(AccountsCopy.money(EntryType.Income, 450.0, "INR").startsWith("+"))
        assertFalse(AccountsCopy.money(EntryType.Expense, 450.0, "INR").startsWith("+"))
    }

    // ---- the form

    @Test fun theFormTypeIsFixedByTheViewAndByTheEntryWhenEditing() {
        assertEquals(EntryType.Expense, ExpenseForm.forNew("INR").type)
        val f = ExpenseForm.forNew("INR", type = EntryType.Income)
        assertEquals(EntryType.Income, f.type)
        assertEquals(EntryType.Income, ExpenseForm.forEdit(income).type)
        assertEquals(ExpenseCategory.Salary, ExpenseForm.forEdit(income).category)
    }

    @Test fun incomeFormValidatesLikeExpensesWithIncomeWording() {
        val today = LocalDate.of(2026, 11, 17)
        val errors = ExpenseForm.forNew("INR", type = EntryType.Income).copy(spentOn = null).validate(today)
        assertEquals(setOf("amount", "description", "spentOn"), errors.keys)
        assertEquals("Describe the income", errors["description"])
        assertTrue(ExpenseForm.forNew("INR", type = EntryType.Income).copy(amount = "500", description = "Gift", category = ExpenseCategory.Gift, spentOn = today).validate(today).isEmpty())
        val wrongCategory = ExpenseForm.forNew("INR", type = EntryType.Income).copy(amount = "500", description = "x", category = ExpenseCategory.Travel, spentOn = today).validate(today)
        assertEquals("Pick a category", wrongCategory["category"])
    }

    @Test fun editingIncomeOnlyPatchesWhatChanged() {
        val unchanged = ExpenseForm.forEdit(income)
        assertTrue(unchanged.toPatch().isEmpty())
        val patch = unchanged.copy(amount = "46000", category = ExpenseCategory.Business).toPatch()
        assertEquals(setOf("amount", "category"), patch.keys)
    }

    // ---- CSV

    @Test fun csvHasATypeColumnFirstLikeTheWeb() {
        val exp = Expense(id = "e1", userId = "u1", amount = 10.0, category = ExpenseCategory.Food, description = "Tea", spentOn = "2026-11-02")
        val csv = ExpenseCsv.build(listOf(exp, income), team = false).split("\r\n")
        assertEquals("﻿Type,Date,Category,Description,Merchant,Payment,Amount,Currency,Source,Synced", csv[0])
        assertTrue(csv[1].startsWith("Expense,2026-11-02,Food & meals,Tea"))
        assertTrue(csv[2].startsWith("Income,2026-11-01,Salary,October salary"))
        assertEquals("Type,Date,Member,Category", ExpenseCsv.build(listOf(income), team = true).removePrefix("﻿").split(",").take(4).joinToString(","))
    }

    @Test fun csvFileNamesSayWhichKindWasExported() {
        val r = DateRange(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 17))
        assertEquals("expenses-2026-11-01-to-2026-11-17.csv", ExpenseCsv.fileName(false, r))
        assertEquals("income-2026-11-01-to-2026-11-17.csv", ExpenseCsv.fileName(false, r, EntryType.Income))
        assertEquals("income-team-2026-11-01-to-2026-11-17.csv", ExpenseCsv.fileName(true, r, EntryType.Income))
    }

    // ---- model defaults (old servers, old cached rows)

    @Test fun anEntryWithoutATypeIsAnExpense() {
        val old = TayJson.decodeFromString(Expense.serializer(), """{"id":"1","amount":5,"category":"food","description":"x","spentOn":"2026-11-01"}""")
        assertEquals(EntryType.Expense, old.type)
        val inc = TayJson.decodeFromString(Expense.serializer(), """{"id":"2","type":"income","amount":5,"category":"salary","description":"x","spentOn":"2026-11-01"}""")
        assertEquals(EntryType.Income, inc.type); assertEquals(ExpenseCategory.Salary, inc.category)
        assertEquals("an unknown type from a newer server is read as an expense", EntryType.Expense,
            TayJson.decodeFromString(Expense.serializer(), """{"id":"3","type":"transfer"}""").type)
        assertEquals(EntryType.Expense, EntryType.fromWire(null)); assertEquals(EntryType.Income, EntryType.fromWire("income"))
    }

    @Test fun incomeLocalSummaryGroupsByIncomeCategory() {
        val items = listOf(income, income.copy(id = "i2", category = ExpenseCategory.Freelance, amount = 5000.0, spentOn = "2026-11-03"))
        val s = ExpenseStats.localSummary(items, "INR", team = false)
        assertEquals(50000.0, s.total, 0.0)
        assertEquals(listOf(ExpenseCategory.Salary, ExpenseCategory.Freelance), s.byCategory.map { it.category })
        assertNull(s.byUser)
    }

    @Test fun incomeUnavailableErrorsAreNotRetryable() {
        val e = ApiError(co.tay.app.core.common.ErrorKind.ServiceUnavailable, ApiError.INCOME_UNAVAILABLE_MESSAGE, 503, ApiError.INCOME_UNAVAILABLE)
        assertTrue(e.isIncomeUnavailable); assertFalse("must not be queued or served from cache", e.retryable)
        assertTrue(ApiError(co.tay.app.core.common.ErrorKind.ServiceUnavailable, "x", 503, "SERVICE_UNAVAILABLE").retryable)
    }
}
