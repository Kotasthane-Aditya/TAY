package co.tay.app.feature.expenses

import co.tay.app.core.common.Ids
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ScoredExpenseCategory
import co.tay.app.data.remote.dto.ScoredNumber
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.domain.model.ExpenseCategory
import java.time.LocalDate

/**
 * Small built-in reader used only when the server cannot answer (offline or AI outage), mirroring the web's local rules
 * fallback. It finds "an amount + what it was for" per sentence; the user still confirms every field.
 */
object LocalExpenseParser {
    private val amountRe = Regex("""(?i)(?:(₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s*)?(\d[\d,]*(?:\.\d{1,2})?)\s*(rupees?|rs\.?|inr|dollars?|usd|euros?|eur|pounds?|gbp|bucks|k)?""")
    private val splitRe = Regex("""(?i)(?:[.;\n]+|\s+and\s+(?:also\s+)?(?=.*\d)|\s+also\s+(?=.*\d))\s*""")
    private val filler = Regex("""(?i)\b(i|we)?\s*(spent|paid|pay|bought|purchased|had an expense of|expense of|expense|cost me|cost|for|on|of|was|were|rupees?|rs|inr|a|the)\b""")

    private val categories: List<Pair<ExpenseCategory, List<String>>> = listOf(
        ExpenseCategory.Fuel to listOf("petrol", "diesel", "fuel", "gas station"),
        ExpenseCategory.Travel to listOf("cab", "taxi", "uber", "ola", "flight", "train", "bus", "metro", "toll", "parking", "auto", "ticket"),
        ExpenseCategory.Food to listOf("lunch", "dinner", "breakfast", "coffee", "tea", "snack", "meal", "restaurant", "food", "swiggy", "zomato"),
        ExpenseCategory.Office to listOf("stationery", "printer", "paper", "pen", "office", "supplies", "cartridge"),
        ExpenseCategory.Utilities to listOf("electricity", "internet", "wifi", "phone bill", "recharge", "water bill", "bill", "rent"),
        ExpenseCategory.Client to listOf("client", "gift", "entertainment", "customer"),
        ExpenseCategory.Medical to listOf("medicine", "doctor", "hospital", "pharmacy", "clinic", "medical"),
        ExpenseCategory.Shopping to listOf("shopping", "clothes", "shoes", "amazon", "flipkart", "bought"),
    )

    fun parse(text: String, today: LocalDate = LocalDate.now(), defaultCurrency: String = "INR"): List<ExpenseCandidate> =
        text.split(splitRe).map { it.trim() }.filter { it.isNotEmpty() }.mapNotNull { parseSentence(it, today, defaultCurrency) }

    private fun parseSentence(sentence: String, today: LocalDate, defaultCurrency: String): ExpenseCandidate? {
        val m = amountRe.find(sentence) ?: return null
        var amount = m.groupValues[2].replace(",", "").toDoubleOrNull() ?: return null
        if (m.groupValues[3].equals("k", ignoreCase = true)) amount *= 1000
        if (amount <= 0) return null
        val currency = currencyOf(m.groupValues[1].ifEmpty { m.groupValues[3] }, defaultCurrency)
        val lower = sentence.lowercase()
        val category = categories.firstOrNull { (_, words) -> words.any { Regex("\\b${Regex.escape(it)}\\b").containsMatchIn(lower) } }?.first
        val date = when {
            "day before yesterday" in lower -> today.minusDays(2)
            "yesterday" in lower -> today.minusDays(1)
            else -> today
        }
        val description = sentence.replace(m.value, " ").replace(Regex("(?i)\\b(today|yesterday|day before yesterday)\\b"), " ")
            .replace(filler, " ").replace(Regex("\\s+"), " ").trim(' ', ',', '-', '.')
            .ifEmpty { sentence.trim() }.replaceFirstChar { it.uppercase() }.take(200)
        return ExpenseCandidate(
            candidateId = Ids.uid("x"),
            sourceText = sentence,
            amount = ScoredNumber(Math.round(amount * 100) / 100.0, 0.7),
            currency = currency,
            category = ScoredExpenseCategory(category ?: ExpenseCategory.Other, if (category != null) 0.6 else 0.3),
            description = ScoredString(description, 0.6),
            spentOn = ScoredString(date.toString(), 0.6),
        )
    }

    private fun currencyOf(marker: String, default: String): String = when (marker.lowercase().trimEnd('.')) {
        "$", "usd", "dollar", "dollars", "bucks" -> "USD"
        "€", "eur", "euro", "euros" -> "EUR"
        "£", "gbp", "pound", "pounds" -> "GBP"
        "₹", "rs", "inr", "rupee", "rupees" -> "INR"
        else -> default
    }
}
