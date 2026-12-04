package co.tay.app.feature.expenses

import co.tay.app.data.remote.dto.ExpenseByDay
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.ExpenseSource
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class ExpenseStatsAuditTest {
    private fun e(id: String, on: String, amount: Double, cur: String = "INR", cat: ExpenseCategory = ExpenseCategory.Food) =
        Expense(id = id, userId = "u", amount = amount, currency = cur, category = cat, description = "d$id", spentOn = on, source = ExpenseSource.Form)

    // The test database on 23 Nov 2026 (a Monday): 2 INR entries and one USD entry today
    private val items = listOf(
        e("1", "2026-11-23", 120.5), e("2", "2026-11-23", 9_999_999.99, cat = ExpenseCategory.Shopping), e("3", "2026-11-23", 50.0, "USD", ExpenseCategory.Travel),
        e("4", "2026-11-22", 300.0), e("5", "2026-11-16", 40.0), e("6", "2026-11-01", 1000.0), e("7", "2026-10-31", 777.0),
    )

    @Test fun cardsNeverAddOtherCurrenciesToTheWorkspaceTotal() {
        val c = ExpenseStats.cards(items, LocalDate.of(2026, 11, 23), "INR")
        assertEquals(PeriodTotal(10_000_120.49, 2), c.today)
        assertEquals(PeriodTotal(10_000_120.49, 2), c.week) // Monday: the week is just today, Sunday 22 is last week
        assertEquals(PeriodTotal(10_001_460.49, 5), c.month)
        // without a currency (old behaviour) the USD amount was added as if it were rupees
        assertEquals(10_000_170.49, ExpenseStats.cards(items, LocalDate.of(2026, 11, 23)).today.total, 0.001)
    }

    @Test fun weekStartsOnMondayAndMonthOnTheFirst() {
        val sunday = LocalDate.of(2026, 11, 22)
        val c = ExpenseStats.cards(items, sunday, "INR")
        assertEquals(PeriodTotal(300.0, 1), c.today); assertEquals(PeriodTotal(340.0, 2), c.week) // Mon 16 .. Sun 22
        assertEquals(LocalDate.of(2026, 11, 16), ExpenseStats.rangeFor(DatePreset.Week, null, null, sunday).from)
        assertEquals(LocalDate.of(2026, 11, 23), ExpenseStats.rangeFor(DatePreset.Week, null, null, LocalDate.of(2026, 11, 23)).from)
        // week that straddles the month boundary: Mon 26 Oct .. Sun 1 Nov
        val nov1 = LocalDate.of(2026, 11, 1)
        assertEquals(LocalDate.of(2026, 10, 26), ExpenseStats.overviewFrom(nov1))
        val c2 = ExpenseStats.cards(listOf(e("a", "2026-10-31", 5.0), e("b", "2026-11-01", 7.0)), nov1, "INR")
        assertEquals(PeriodTotal(12.0, 2), c2.week); assertEquals(PeriodTotal(7.0, 1), c2.month); assertEquals(PeriodTotal(7.0, 1), c2.today)
    }

    @Test fun localSummaryLeavesOtherCurrenciesOutAndReportsThem() {
        val s = ExpenseStats.localSummary(items, "INR", team = false)
        assertEquals(10_002_237.49, s.total, 0.001); assertEquals(6, s.count)
        assertEquals(6, s.byCategory.sumOf { it.count }); assertTrue(s.byCategory.none { it.category == ExpenseCategory.Travel })
        assertEquals(s.total, s.byDay.sumOf { it.total }, 0.001)
        assertEquals(1, s.otherCurrencies.size); assertEquals("USD", s.otherCurrencies[0].currency); assertEquals(50.0, s.otherCurrencies[0].total, 0.0)
    }

    @Test fun otherCurrencyNoteAndDayHeaders() {
        assertNull(ExpenseStats.otherCurrencyNote(emptyList()))
        val others = ExpenseStats.otherCurrencies(items, "INR")
        val note = ExpenseStats.otherCurrencyNote(others)!!
        assertTrue(note, note.startsWith("Not included in totals: ") && note.contains("1 entry") && note.contains("USD"))
        val today = items.take(3)
        val header = ExpenseStats.dayTotalText(today, "INR", EntryType.Expense)
        assertTrue(header, header.contains(" + ") && header.contains("10,000,120.49"))
        // a day with only foreign entries shows just those, not a bogus 0
        val only = ExpenseStats.dayTotalText(listOf(items[2]), "INR", EntryType.Expense)
        assertTrue(only, !only.contains("0.00 +") && !only.contains(" + "))
    }

    @Test fun compactMoneyHandlesHugeAndOddValues() {
        assertEquals("₹1Cr", ExpenseStats.compactMoney(10_000_000.0, "INR")); assertEquals("₹1.2L", ExpenseStats.compactMoney(120_000.0, "INR"))
        assertEquals("₹999", ExpenseStats.compactMoney(999.0, "INR")); assertEquals("₹0", ExpenseStats.compactMoney(0.0, "INR"))
        assertEquals("$1.5M", ExpenseStats.compactMoney(1_500_000.0, "USD"))
    }

    @Test fun trendHasZeroDaysFilledAndTotalsPreserved() {
        val days = ExpenseStats.fillDays(listOf(ExpenseByDay("2026-11-23", 10_000_120.49), ExpenseByDay("2026-11-01", 1000.0)), DateRange(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 23)))
        assertEquals(23, days.size); assertEquals(10_001_120.49, days.sumOf { it.total }, 0.001); assertEquals(0.0, days[1].total, 0.0)
        assertEquals(1, ExpenseStats.fillDays(emptyList(), DateRange(LocalDate.of(2026, 11, 23), LocalDate.of(2026, 11, 23))).size)
        assertEquals(0, ExpenseStats.fillDays(emptyList(), DateRange(LocalDate.of(2026, 11, 24), LocalDate.of(2026, 11, 23))).size)
    }
}
