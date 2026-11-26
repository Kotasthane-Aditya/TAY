package co.tay.app.feature.expenses

import co.tay.app.data.remote.dto.ExpenseByCategory
import co.tay.app.data.remote.dto.ExpenseByDay
import co.tay.app.data.remote.dto.ExpenseOtherCurrency
import co.tay.app.data.remote.dto.ExpenseSummaryResponse
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import co.tay.app.core.i18n.tr

enum class DatePreset {
    Week, Month, Last30, Custom;

    val label: String get() = when (this) { Week -> tr("This week"); Month -> tr("This month"); Last30 -> tr("Last 30 days"); Custom -> tr("Custom") }
}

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
            a >= 1e7 -> f(a / 1e7, tr("Cr"))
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

    /** Entries in the workspace [currency]; amounts in other currencies must never be added to its totals. */
    fun inCurrency(items: List<Expense>, currency: String): List<Expense> = items.filter { it.currency.equals(currency, ignoreCase = true) }

    /** What is left out of the workspace-currency totals, one row per other currency (largest count first). */
    fun otherCurrencies(items: List<Expense>, currency: String): List<ExpenseOtherCurrency> =
        items.filter { !it.currency.equals(currency, ignoreCase = true) }.groupBy { it.currency.uppercase() }
            .map { (cur, xs) -> ExpenseOtherCurrency(cur, sum(xs), xs.size) }.sortedWith(compareByDescending<ExpenseOtherCurrency> { it.count }.thenBy { it.currency })

    /** Group header total: the workspace-currency sum, plus any other-currency entries shown separately ("₹300.00 + US$50.00"). */
    fun dayTotalText(items: List<Expense>, currency: String, type: EntryType): String {
        val own = inCurrency(items, currency)
        val head = if (own.isEmpty() && items.isNotEmpty()) null else AccountsCopy.money(type, sum(own), currency)
        val others = otherCurrencies(items, currency).map { AccountsCopy.money(type, it.total, it.currency) }
        return (listOfNotNull(head) + others).joinToString(" + ")
    }

    /** "Not included: US$50.00 (1 entry)" when entries in other currencies were left out of the totals, else null. */
    fun otherCurrencyNote(others: List<ExpenseOtherCurrency>): String? =
        if (others.isEmpty()) null
        else tr(
            "Not included in totals: {list}",
            "list" to others.joinToString(" · ") {
                tr("{amount} ({count, plural, one {# entry} other {# entries}}, {currency})", "amount" to co.tay.app.core.utilities.Format.money(it.total, it.currency), "count" to it.count, "currency" to it.currency)
            },
        )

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

    fun cards(items: List<Expense>, today: LocalDate = LocalDate.now(), currency: String? = null): PeriodCards {
        val own = if (currency == null) items else inCurrency(items, currency)
        fun pick(from: LocalDate) = own.filter { it.spentOn >= from.toString() && it.spentOn <= today.toString() }.let { PeriodTotal(sum(it), it.size) }
        return PeriodCards(
            today = pick(today),
            week = pick(today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))),
            month = pick(today.withDayOfMonth(1)),
        )
    }

    /** Local fallback for `/expenses/summary` (offline, or when the summary call fails): same shape as the server. */
    fun localSummary(all: List<Expense>, currency: String, team: Boolean): ExpenseSummaryResponse {
        val items = inCurrency(all, currency)
        return ExpenseSummaryResponse(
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
        otherCurrencies = otherCurrencies(all, currency),
    )
    }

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
            today -> tr("Today")
            today.minusDays(1) -> tr("Yesterday")
            else -> d.format(java.time.format.DateTimeFormatter.ofPattern("EEE, d MMM yyyy", co.tay.app.core.i18n.I18n.formatLocale()))
        }
    }
}

/** CSV export (web `exportCsv`): UTF-8 BOM so Excel shows ₹ and names correctly, CRLF rows, RFC 4180 quoting. */
object ExpenseCsv {
    private fun esc(v: Any?): String {
        val s = v?.toString().orEmpty()
        return if (s.any { it == '"' || it == ',' || it == '\n' || it == '\r' }) "\"" + s.replace("\"", "\"\"") + "\"" else s
    }

    /** Same columns for both kinds; [Type] says "Expense" or "Income" per row (each view only contains one kind). */
    fun build(items: List<Expense>, team: Boolean): String {
        val header = listOf(tr("Type"), tr("Date")) + (if (team) listOf(tr("Member")) else emptyList()) +
            listOf(tr("Category"), tr("Description"), tr("Merchant"), tr("Payment"), tr("Amount"), tr("Currency"), tr("Source"), tr("Synced"))
        val rows = items.map { e ->
            listOf<Any?>(typeLabel(e.type), e.spentOn) + (if (team) listOf(e.userName.orEmpty()) else emptyList()) +
                listOf(e.category.fullLabel(), e.description, e.merchant, e.paymentMethod, e.amount, e.currency, e.source.label(), if (e.pendingSync) tr("No") else tr("Yes"))
        }
        return "\uFEFF" + (listOf(header) + rows).joinToString("\r\n") { r -> r.joinToString(",") { esc(it) } }
    }

    fun typeLabel(type: EntryType) = if (type == EntryType.Income) tr("Income") else tr("Expense")

    fun fileName(team: Boolean, range: DateRange, type: EntryType = EntryType.Expense) =
        "${if (type == EntryType.Income) "income" else "expenses"}-${if (team) "team-" else ""}${range.from}-to-${range.to}.csv"
}
