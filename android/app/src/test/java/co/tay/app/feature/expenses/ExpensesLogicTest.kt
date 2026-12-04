package co.tay.app.feature.expenses

import co.tay.app.data.remote.dto.ExpenseByDay
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.ExpenseSource
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ExpensesLogicTest {
    private val today = LocalDate.of(2026, 11, 17) // a Tuesday

    private fun expense(id: String, on: String, amount: Double, cat: ExpenseCategory = ExpenseCategory.Food, user: String = "u1", pending: Boolean = false, merchant: String? = null) =
        Expense(id = id, userId = user, userName = "User $user", amount = amount, category = cat, description = "d$id", spentOn = on, merchant = merchant, source = ExpenseSource.Form, pendingSync = pending)

    // ---- validation

    @Test fun amountParsing() {
        assertEquals(1250.5, ExpenseRules.parseAmount("1,250.50")!!, 0.0)
        assertEquals(12.35, ExpenseRules.parseAmount(" 12.345 ")!!, 0.0)
        for (bad in listOf("", "0", "-5", "abc", "NaN", "Infinity")) assertNull(bad, ExpenseRules.parseAmount(bad))
    }

    @Test fun validationMatchesTheWebRules() {
        assertTrue(ExpenseRules.issues("450", "Cab", "2026-11-17", today).isEmpty())
        val all = ExpenseRules.issues("", " ", "", today)
        assertEquals(setOf(ExpenseField.Amount, ExpenseField.Description, ExpenseField.SpentOn), all.keys)
        assertEquals("Enter an amount greater than 0", all[ExpenseField.Amount])
        assertEquals("The date can't be in the future", ExpenseRules.issues("1", "x", "2026-11-18", today)[ExpenseField.SpentOn])
        assertTrue(ExpenseField.Amount in ExpenseRules.issues("20000000", "x", "2026-11-17", today))
        assertTrue(ExpenseField.SpentOn in ExpenseRules.issues("1", "x", "17/11/2026", today))
    }

    @Test fun draftCorrectionsAreRecordedOnceAndLinkedToTheExtraction() {
        val d = co.tay.app.data.remote.dto.ExpenseCandidate("e1").toDraft()
            .edited(ExpenseField.Amount) { it.copy(amount = "10") }.edited(ExpenseField.Amount) { it.copy(amount = "11") }.edited(null) { it.copy(include = false) }
        assertEquals(listOf(ExpenseField.Amount), d.corrections)
        assertEquals(listOf("amount"), d.extractionLink("ex-1")?.corrections); assertNull(d.extractionLink(null)); assertNull(d.extractionLink(""))
        assertEquals(listOf("description"), ExpenseRules.feedbackCorrections(listOf(ExpenseField.Amount, ExpenseField.Description, ExpenseField.Category)))
    }

    @Test fun amountsAreShownLikeTheWeb() {
        assertEquals("450", formatAmountInput(450.0)); assertEquals("450.5", formatAmountInput(450.5)); assertEquals("0.25", formatAmountInput(0.25))
    }

    // ---- manual form

    @Test fun formValidationReportsFieldNames() {
        val errors = ExpenseForm.forNew("INR").copy(spentOn = null).validate(today)
        assertEquals(setOf("amount", "description", "spentOn"), errors.keys)
        assertTrue(ExpenseForm.forNew("INR").copy(amount = "99", description = "Lunch", spentOn = today).validate(today).isEmpty())
    }

    @Test fun createRequestTrimsAndDropsEmptyOptionals() {
        val r = ExpenseForm.forNew("USD").copy(amount = "1,200", description = " Taxi ", spentOn = today, merchant = " ", paymentMethod = "", taskId = "").toCreateRequest()
        assertEquals(1200.0, r.amount, 0.0); assertEquals("Taxi", r.description); assertEquals("USD", r.currency); assertEquals("2026-11-17", r.spentOn)
        assertNull(r.merchant); assertNull(r.paymentMethod); assertNull(r.taskId); assertEquals(ExpenseSource.Form, r.source)
    }

    @Test fun editSendsOnlyChangedFieldsAndClearsWithExplicitValues() {
        val original = expense("1", "2026-11-10", 100.0, merchant = "Cafe").copy(paymentMethod = "UPI", taskId = "t1")
        val unchanged = ExpenseForm.forEdit(original)
        assertTrue(unchanged.toPatch().isEmpty())
        val changed = unchanged.copy(amount = "120", merchant = "", paymentMethod = "", taskId = "", category = ExpenseCategory.Travel, spentOn = today)
        val p = changed.toPatch()
        assertEquals(setOf("amount", "category", "spentOn", "merchant", "paymentMethod", "taskId"), p.keys)
        assertEquals(120.0, p["amount"]!!.jsonPrimitive.content.toDouble(), 0.0)
        assertEquals("travel", p["category"]!!.jsonPrimitive.content)
        assertEquals("", p["merchant"]!!.jsonPrimitive.content)
        assertEquals(JsonNull, p["taskId"])
    }

    // ---- ranges, aggregates, grouping

    @Test fun presetRanges() {
        assertEquals(DateRange(LocalDate.of(2026, 11, 16), today), ExpenseStats.rangeFor(DatePreset.Week, null, null, today))
        assertEquals(DateRange(LocalDate.of(2026, 11, 1), today), ExpenseStats.rangeFor(DatePreset.Month, null, null, today))
        assertEquals(DateRange(LocalDate.of(2026, 10, 19), today), ExpenseStats.rangeFor(DatePreset.Last30, null, null, today))
        assertEquals(DateRange(LocalDate.of(2026, 10, 19), LocalDate.of(2026, 11, 2)), ExpenseStats.rangeFor(DatePreset.Custom, null, LocalDate.of(2026, 11, 2), today))
        assertTrue(ExpenseStats.customInvalid(DatePreset.Custom, today, today.minusDays(1))); assertFalse(ExpenseStats.customInvalid(DatePreset.Month, today, today.minusDays(1)))
        assertEquals(LocalDate.of(2026, 11, 1), ExpenseStats.overviewFrom(today))
    }

    @Test fun periodCards() {
        val items = listOf(expense("1", "2026-11-17", 100.0), expense("2", "2026-11-16", 50.25), expense("3", "2026-11-03", 10.0), expense("4", "2026-10-30", 999.0))
        val c = ExpenseStats.cards(items, today)
        assertEquals(PeriodTotal(100.0, 1), c.today); assertEquals(PeriodTotal(150.25, 2), c.week); assertEquals(PeriodTotal(160.25, 3), c.month)
    }

    @Test fun localSummaryFallsBackToTheSameShapeAsTheServer() {
        val items = listOf(expense("1", "2026-11-17", 100.0), expense("2", "2026-11-17", 20.0, ExpenseCategory.Travel), expense("3", "2026-11-16", 30.0, user = "u2"))
        val s = ExpenseStats.localSummary(items, "INR", team = true)
        assertEquals(150.0, s.total, 0.0); assertEquals(3, s.count)
        assertEquals(listOf(ExpenseCategory.Food, ExpenseCategory.Travel), s.byCategory.map { it.category })
        assertEquals(listOf("2026-11-16", "2026-11-17"), s.byDay.map { it.date })
        assertEquals(listOf("u1", "u2"), s.byUser!!.map { it.userId }); assertNull(ExpenseStats.localSummary(items, "INR", false).byUser)
    }

    @Test fun dailyTrendHasOneEntryPerDay() {
        val days = ExpenseStats.fillDays(listOf(ExpenseByDay("2026-11-16", 5.0)), DateRange(LocalDate.of(2026, 11, 15), today))
        assertEquals(listOf(0.0, 5.0, 0.0), days.map { it.total }); assertEquals(3, days.size)
        assertEquals(370, ExpenseStats.fillDays(emptyList(), DateRange(today.minusDays(2000), today)).size)
    }

    @Test fun groupingAndDayLabels() {
        val g = ExpenseStats.groupByDay(listOf(expense("1", "2026-11-16", 1.0), expense("2", "2026-11-17", 1.0), expense("3", "2026-11-16", 1.0)))
        assertEquals(listOf("2026-11-17", "2026-11-16"), g.map { it.first }); assertEquals(2, g[1].second.size)
        assertEquals("Today", ExpenseStats.dayLabel("2026-11-17", today)); assertEquals("Yesterday", ExpenseStats.dayLabel("2026-11-16", today))
    }

    @Test fun compactMoney() {
        assertEquals("₹1.2K", ExpenseStats.compactMoney(1234.0, "INR").replace(Regex("^[^0-9]*"), "₹"))
        assertTrue(ExpenseStats.compactMoney(250000.0, "INR").endsWith("2.5L")); assertTrue(ExpenseStats.compactMoney(25_000_000.0, "INR").endsWith("2.5Cr"))
        assertTrue(ExpenseStats.compactMoney(2_500_000.0, "USD").endsWith("2.5M")); assertTrue(ExpenseStats.compactMoney(450.0, "INR").endsWith("450"))
    }

    @Test fun csvExportQuotesAndIncludesBom() {
        val e = expense("1", "2026-11-17", 99.5, merchant = "Cafe, \"Best\"").copy(pendingSync = true)
        val csv = ExpenseCsv.build(listOf(e), team = false)
        assertTrue(csv.startsWith("﻿Type,Date,Category,Description,Merchant,Payment,Amount,Currency,Source,Synced\r\n"))
        assertTrue(csv.contains("\"Cafe, \"\"Best\"\"\"")); assertTrue(csv.trimEnd().endsWith("Form,No"))
        assertTrue(ExpenseCsv.build(listOf(e), team = true).contains("Member")); assertEquals("expenses-team-2026-11-01-to-2026-11-17.csv", ExpenseCsv.fileName(true, DateRange(LocalDate.of(2026, 11, 1), today)))
    }

    // ---- local (offline) reader

    @Test fun localParserReadsAmountCategoryAndDay() {
        val r = LocalExpenseParser.parse("Spent 450 on a cab to the client office yesterday", today)
        assertEquals(1, r.size)
        assertEquals(450.0, r[0].amount.value, 0.0); assertEquals(ExpenseCategory.Travel, r[0].category.value); assertEquals("2026-11-16", r[0].spentOn.value)
        assertEquals("INR", r[0].currency); assertTrue(r[0].description.value.contains("cab", ignoreCase = true))
    }

    @Test fun localParserHandlesSeveralExpensesCurrenciesAndNoAmount() {
        val two = LocalExpenseParser.parse("Paid ₹1,200 for lunch and also bought $15 stationery", today)
        assertEquals(listOf(1200.0, 15.0), two.map { it.amount.value }); assertEquals("USD", two[1].currency)
        assertEquals(ExpenseCategory.Food, two[0].category.value)
        assertTrue(LocalExpenseParser.parse("remember to call mom", today).isEmpty())
    }
}
