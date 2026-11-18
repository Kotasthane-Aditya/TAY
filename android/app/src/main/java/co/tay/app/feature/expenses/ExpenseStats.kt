package co.tay.app.feature.expenses

import co.tay.app.data.remote.dto.ExpenseByCategory
import co.tay.app.data.remote.dto.ExpenseByDay
import co.tay.app.data.remote.dto.ExpenseSummaryResponse
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

enum class DatePreset(val label: String) { Week("This week"), Month("This month"), Last30("Last 30 days"), Custom("Custom") }

data class DateRange(val from: LocalDate, val to: LocalDate)

data class PeriodTotal(val total: Double, val count: Int)
data class PeriodCards(val today: PeriodTotal, val week: PeriodTotal, val month: PeriodTotal)

/** Pure aggregation and range logic of the expenses screen (web `ExpensesPage` helpers). */
object ExpenseStats {
    fun round2(v: Double) = Math.round(v * 100) / 100.0

    /** Short money for chart centres and axes: ₹1.2K, ₹3.4L, ₹1.1Cr (Indian units for INR, K/M otherwise). */
    fun compactMoney(amount: Double, currency: String): String {
        val symbol = ExpenseRules.currencySymbol(currency)
        val a = Math.abs(amount)
        fun f(v: Double, unit: String) = (if (amount < 0) "-" else "") + symbol + String.format(java.util.Locale.US, "%.1f", v).removeSuffix(".0") + unit
        return if (currency == "INR") when {
            a >= 1e7 -> f(a / 1e7, "Cr")
            a >= 1e5 -> f(a / 1e5, "L")
            a >= 1e3 -> f(a / 1e3, "K")
            else -> f(a, "")
        } else when {
            a >= 1e6 -> f(a / 1e6, "M")
            a >= 1e3 -> f(a / 1e3, "K")
            else -> f(a, "")
        }
    }

    fun sum(items: List<Expense>) = round2(items.sumOf { it.amount })

    /** The range for a preset; a missing custom bound falls back to the 30-day window like the web. */
    fun rangeFor(preset: DatePreset, customFrom: LocalDate?, customTo: LocalDate?, today: LocalDate = LocalDate.now()): DateRange = when (preset) {
        DatePreset.Week -> DateRange(today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)), today)
        DatePreset.Month -> DateRange(today.withDayOfMonth(1), today)
        DatePreset.Last30 -> DateRange(today.minusDays(29), today)
        DatePreset.Custom -> DateRange(customFrom ?: today.minusDays(29), customTo ?: today)
    }

    fun customInvalid(preset: DatePreset, from: LocalDate?, to: LocalDate?) = preset == DatePreset.Custom && from != null && to != null && from.isAfter(to)

    /** Earliest day needed for the Today / This week / This month cards. */
    fun overviewFrom(today: LocalDate = LocalDate.now()): LocalDate =
        minOf(today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)), today.withDayOfMonth(1))

    fun cards(items: List<Expense>, today: LocalDate = LocalDate.now()): PeriodCards {
        fun pick(from: LocalDate) = items.filter { it.spentOn >= from.toString() && it.spentOn <= today.toString() }.let { PeriodTotal(sum(it), it.size) }
        return PeriodCards(
            today = pick(today),
            week = pick(today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))),
            month = pick(today.withDayOfMonth(1)),
        )
    }

    /** Local fallback for `/expenses/summary` (offline, or when the summary call fails): same shape as the server. */
    fun localSummary(items: List<Expense>, currency: String, team: Boolean): ExpenseSummaryResponse = ExpenseSummaryResponse(
        currency = currency,
        total = sum(items),
        count = items.size,
        byCategory = ExpenseCategory.entries.mapNotNull { c ->
            items.filter { it.category == c }.takeIf { it.isNotEmpty() }?.let { ExpenseByCategory(c, sum(it), it.size) }
        }.sortedByDescending { it.total },
        byDay = items.groupBy { it.spentOn }.map { (d, xs) -> ExpenseByDay(d, sum(xs)) }.sortedBy { it.date },
        byUser = if (team) items.groupBy { it.userId }.map { (id, xs) ->
            co.tay.app.data.remote.dto.ExpenseByUser(id, xs.firstOrNull()?.userName.orEmpty(), sum(xs), xs.size)
        }.sortedByDescending { it.total } else null,
    )

    /** One entry per calendar day in [range] (zero where nothing was spent); capped so a huge custom range stays cheap. */
    fun fillDays(byDay: List<ExpenseByDay>, range: DateRange, maxDays: Int = 370): List<ExpenseByDay> {
        val totals = byDay.associate { it.date to it.total }
        val days = java.time.temporal.ChronoUnit.DAYS.between(range.from, range.to).toInt() + 1
        if (days <= 0) return emptyList()
        val start = if (days > maxDays) range.to.minusDays(maxDays - 1L) else range.from
        return generateSequence(start) { it.plusDays(1) }.takeWhile { !it.isAfter(range.to) }
            .map { ExpenseByDay(it.toString(), totals[it.toString()] ?: 0.0) }.toList()
    }

    /** Entries grouped by day, newest day first. */
    fun groupByDay(items: List<Expense>): List<Pair<String, List<Expense>>> =
        items.groupBy { it.spentOn }.toList().sortedByDescending { it.first }

    fun dayLabel(ymd: String, today: LocalDate = LocalDate.now()): String {
        val d = runCatching { LocalDate.parse(ymd) }.getOrNull() ?: return ymd
        return when (d) {
            today -> "Today"
            today.minusDays(1) -> "Yesterday"
            else -> d.format(java.time.format.DateTimeFormatter.ofPattern("EEE, d MMM yyyy", java.util.Locale.getDefault()))
        }
    }
}

/** CSV export (web `exportCsv`): UTF-8 BOM so Excel shows ₹ and names correctly, CRLF rows, RFC 4180 quoting. */
object ExpenseCsv {
    private fun esc(v: Any?): String {
        val s = v?.toString().orEmpty()
        return if (s.any { it == '"' || it == ',' || it == '\n' || it == '\r' }) "\"" + s.replace("\"", "\"\"") + "\"" else s
    }

    fun build(items: List<Expense>, team: Boolean): String {
        val header = listOf("Date") + (if (team) listOf("Member") else emptyList()) +
            listOf("Category", "Description", "Merchant", "Payment", "Amount", "Currency", "Source", "Synced")
        val rows = items.map { e ->
            listOf<Any?>(e.spentOn) + (if (team) listOf(e.userName.orEmpty()) else emptyList()) +
                listOf(e.category.fullLabel(), e.description, e.merchant, e.paymentMethod, e.amount, e.currency, e.source.label(), if (e.pendingSync) "No" else "Yes")
        }
        return "\uFEFF" + (listOf(header) + rows).joinToString("\r\n") { r -> r.joinToString(",") { esc(it) } }
    }

    fun fileName(team: Boolean, range: DateRange) = "expenses-${if (team) "team-" else ""}${range.from}-to-${range.to}.csv"
}
