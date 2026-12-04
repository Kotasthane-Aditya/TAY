package co.tay.app.feature.expenses

import co.tay.app.domain.model.EntryType
import org.junit.Assert.assertEquals
import org.junit.Test

/** The Individual / Organizational layout of the Accounts page. */
class AccountsGroupTest {
    @Test fun `each view belongs to the right side`() {
        assertEquals(AccountsGroup.Individual, AccountsView.MyExpenses.group)
        assertEquals(AccountsGroup.Individual, AccountsView.MyIncome.group)
        assertEquals(AccountsGroup.Organizational, AccountsView.TeamExpenses.group)
        assertEquals(AccountsGroup.Organizational, AccountsView.TeamIncome.group)
    }

    @Test fun `individual shows my expenses then my income, organizational team expenses then team income`() {
        assertEquals(listOf(AccountsView.MyExpenses, AccountsView.MyIncome), AccountsView.inGroup(AccountsGroup.Individual, canTeam = true))
        assertEquals(listOf(AccountsView.TeamExpenses, AccountsView.TeamIncome), AccountsView.inGroup(AccountsGroup.Organizational, canTeam = true))
    }

    @Test fun `without team access there is no organizational side`() {
        assertEquals(listOf(AccountsView.MyExpenses, AccountsView.MyIncome), AccountsView.inGroup(AccountsGroup.Individual, canTeam = false))
        assertEquals(emptyList<AccountsView>(), AccountsView.inGroup(AccountsGroup.Organizational, canTeam = false))
    }

    @Test fun `switching side keeps expenses as expenses and income as income`() {
        assertEquals(AccountsView.TeamExpenses, AccountsView.switchedTo(AccountsView.MyExpenses, AccountsGroup.Organizational, true))
        assertEquals(AccountsView.TeamIncome, AccountsView.switchedTo(AccountsView.MyIncome, AccountsGroup.Organizational, true))
        assertEquals(AccountsView.MyExpenses, AccountsView.switchedTo(AccountsView.TeamExpenses, AccountsGroup.Individual, true))
        assertEquals(AccountsView.MyIncome, AccountsView.switchedTo(AccountsView.TeamIncome, AccountsGroup.Individual, true))
    }

    @Test fun `switching to the side you are already on changes nothing`() {
        assertEquals(AccountsView.MyIncome, AccountsView.switchedTo(AccountsView.MyIncome, AccountsGroup.Individual, true))
    }

    @Test fun `a person who cannot see the team stays where they are`() {
        assertEquals(AccountsView.MyIncome, AccountsView.switchedTo(AccountsView.MyIncome, AccountsGroup.Organizational, false))
    }

    @Test fun `the type of each view is unchanged by the grouping`() {
        assertEquals(EntryType.Expense, AccountsView.TeamExpenses.type)
        assertEquals(EntryType.Income, AccountsView.TeamIncome.type)
    }
}
