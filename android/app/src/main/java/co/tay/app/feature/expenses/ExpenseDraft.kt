package co.tay.app.feature.expenses

import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ExtractionLink
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Ownership
import java.time.LocalDate
import java.util.Locale

/** Fields a user can correct on an expense suggestion (sent back as `extraction.corrections`). */
enum class ExpenseField(val wire: String) {
    Amount("amount"), Category("category"), Description("description"), SpentOn("spentOn"), Merchant("merchant"),
    Type("type"), Ownership("ownership"),
}

/**
 * Editable expense suggestion, shared by the review screen and the quick-add bar. Nothing is saved until confirmed.
 * [amount] stays text so the user can type freely; it is parsed with [ExpenseRules.parseAmount] on save.
 */
data class ExpenseDraft(
    val candidateId: String,
    val include: Boolean = true,
    val sourceText: String = "",
    val amount: String,
    val currency: String,
    val category: ExpenseCategory,
    val description: String,
    /** YYYY-MM-DD */
    val spentOn: String,
    val merchant: String = "",
    val paymentMethod: String? = null,
    val corrections: List<ExpenseField> = emptyList(),
    val original: ExpenseCandidate,
    /** Expense or income: decides the endpoint (`/expenses` or `/income`) and which categories are offered. */
    val type: EntryType = EntryType.Expense,
    /** Personal or organizational: sent with the entry. */
    val ownership: Ownership = Ownership.Personal,
    /** True when the user turned another kind of item into this one in the review: it is no longer the assistant's suggestion. */
    val converted: Boolean = false,
) {
    /** Expense ⇄ income. A category that does not exist on the other side becomes "Other" (the one both sides share). */
    fun withType(next: EntryType): ExpenseDraft =
        if (next == type) this else copy(type = next, category = category.takeIf { it.isValidFor(next) } ?: ExpenseCategory.Other)

    /** Applies [change] and records [field] as corrected (once). */
    fun edited(field: ExpenseField?, change: (ExpenseDraft) -> ExpenseDraft): ExpenseDraft {
        val next = change(this)
        return if (field == null || field in corrections) next else next.copy(corrections = corrections + field)
    }

    /** A converted item was not suggested as money, so it is not linked to the extraction (the server would count a correction it cannot name). */
    fun extractionLink(extractionId: String?): ExtractionLink? =
        if (converted) null else extractionId?.takeIf { it.isNotBlank() }?.let { ExtractionLink(it, candidateId, corrections.map { f -> f.wire }) }

    val issues: Map<ExpenseField, String> get() = ExpenseRules.issues(amount, description, spentOn)
}

/** [defaultOwnership]: used when the assistant did not hear "personal" or "organizational" (the review passes the account type's default). */
fun ExpenseCandidate.toDraft(defaultOwnership: Ownership = Ownership.Personal): ExpenseDraft = ExpenseDraft(
    candidateId = candidateId,
    sourceText = sourceText,
    amount = formatAmountInput(amount.value),
    currency = currency,
    // An income candidate never keeps an expense-only category (and vice versa).
    category = category.value.takeIf { it.isValidFor(type) } ?: ExpenseCategory.Other,
    type = type,
    ownership = ownership ?: defaultOwnership,
    description = description.value,
    spentOn = spentOn.value,
    merchant = merchant.orEmpty(),
    paymentMethod = paymentMethod,
    original = this,
)

/** 450.0 → "450", 450.5 → "450.5" (the web `String(number)`). */
fun formatAmountInput(v: Double): String =
    if (v % 1.0 == 0.0 && v < 1e12) v.toLong().toString() else java.math.BigDecimal.valueOf(v).stripTrailingZeros().toPlainString()

/** Client-side expense rules, ported from web `expenseDraft.ts` plus the server's amount limit. */
object ExpenseRules {
    const val MAX_AMOUNT = 10_000_000.0
    const val AMOUNT_MESSAGE = "Enter an amount greater than 0"

    /** "1,250.50" → 1250.5; null when it is not a positive number. */
    fun parseAmount(input: String): Double? {
        val n = input.replace(Regex("[,\\s]"), "").toDoubleOrNull() ?: return null
        if (!n.isFinite() || n <= 0) return null
        return Math.round(n * 100) / 100.0
    }

    fun issues(amount: String, description: String, spentOn: String, today: LocalDate = LocalDate.now()): Map<ExpenseField, String> {
        val e = linkedMapOf<ExpenseField, String>()
        val parsed = parseAmount(amount)
        if (parsed == null) e[ExpenseField.Amount] = AMOUNT_MESSAGE
        else if (parsed > MAX_AMOUNT) e[ExpenseField.Amount] = "Amount must be 1,00,00,000 or less"
        if (description.isBlank()) e[ExpenseField.Description] = "Add a short description"
        else if (description.trim().length > 500) e[ExpenseField.Description] = "Use at most 500 characters"
        val date = runCatching { LocalDate.parse(spentOn) }.getOrNull()
        if (!Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(spentOn) || date == null) e[ExpenseField.SpentOn] = "Pick a date"
        else if (date.isAfter(today)) e[ExpenseField.SpentOn] = "The date can't be in the future"
        return e
    }

    /** Which review corrections the server's `/ai/feedback` accepts (it only knows task field names). */
    private val FEEDBACK_FIELDS = setOf("title", "description", "dueAt", "categoryId", "tags", "priority", "followUp", "assigneeIds")
    fun feedbackCorrections(corrections: List<ExpenseField>): List<String> = corrections.map { it.wire }.filter { it in FEEDBACK_FIELDS }

    fun money(amount: Double, currency: String): String = co.tay.app.core.utilities.Format.money(amount, currency)

    fun currencySymbol(currency: String): String = runCatching {
        java.util.Currency.getInstance(currency).getSymbol(Locale.getDefault())
    }.getOrDefault(currency)
}
