package co.tay.app.feature.expenses

import co.tay.app.core.utilities.patch
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.ExpenseSource
import co.tay.app.domain.model.Ownership
import kotlinx.serialization.json.JsonObject
import java.time.LocalDate
import co.tay.app.core.i18n.tr

/** State of the manual add/edit form. [editing] is the original expense in edit mode (online only, like the web). */
data class ExpenseForm(
    /** Fixed by the Accounts view the form was opened from (and by the entry when editing); never changed in the form. */
    val type: EntryType = EntryType.Expense,
    val editing: Expense? = null,
    val amount: String = "",
    val currency: String = "INR",
    val category: ExpenseCategory = ExpenseCategory.Other,
    val description: String = "",
    val spentOn: LocalDate? = LocalDate.now(),
    val merchant: String = "",
    val paymentMethod: String = "",
    val taskId: String = "",
    /** Personal or organizational: sent with the entry. New entries start as the account type's default. */
    val ownership: Ownership = Ownership.Personal,
    /** Edit mode: what the entry was, so only a real change is sent. */
    val ownershipBefore: Ownership? = null,
    /** Field name → message (client validation and server 422 fields). */
    val errors: Map<String, String> = emptyMap(),
    val busy: Boolean = false,
) {
    val isEdit: Boolean get() = editing != null

    /** Client-side validation, same rules as the web form (`expenseDraftIssues`). Keys are the API field names. */
    fun validate(today: LocalDate = LocalDate.now()): Map<String, String> =
        ExpenseRules.issues(amount, description, spentOn?.toString().orEmpty(), today).mapKeys { it.key.wire }.toMutableMap().also { m ->
            if (type == EntryType.Income && description.isBlank() && "description" in m) m["description"] = AccountsCopy.descriptionRequired(type)
            if (!category.isValidFor(type)) m["category"] = tr("Pick a category")
        }

    fun toCreateRequest(): CreateExpenseRequest = CreateExpenseRequest(
        amount = requireNotNull(ExpenseRules.parseAmount(amount)) { "amount" },
        currency = currency,
        category = category,
        description = description.trim(),
        spentOn = requireNotNull(spentOn).toString(),
        paymentMethod = paymentMethod.ifBlank { null },
        merchant = merchant.trim().ifBlank { null },
        taskId = taskId.ifBlank { null },
        source = ExpenseSource.Form,
        ownership = ownership,
    )

    /** Only the fields that changed (empty when nothing did). Cleared optional fields are sent as explicit values/nulls. */
    fun toPatch(): JsonObject {
        val e = requireNotNull(editing)
        val amountValue = ExpenseRules.parseAmount(amount)
        return patch {
            if (amountValue != null && amountValue != e.amount) set("amount", amountValue)
            if (currency != e.currency) set("currency", currency)
            if (category != e.category) set("category", category.wire)
            if (description.trim() != e.description) set("description", description.trim())
            if (spentOn != null && spentOn.toString() != e.spentOn) set("spentOn", spentOn.toString())
            if (merchant.trim() != e.merchant.orEmpty()) set("merchant", merchant.trim())
            if (paymentMethod != e.paymentMethod.orEmpty()) set("paymentMethod", paymentMethod)
            if (taskId != e.taskId.orEmpty()) set("taskId", taskId.ifBlank { null })
            if (ownership != (ownershipBefore ?: e.ownership)) set("ownership", ownership.wire)
        }
    }

    companion object {
        /** [accountType]: what an entry without an ownership (older server or cache) counts as, so the form shows the same as the list. */
        fun forEdit(e: Expense, accountType: AccountType? = null) = ExpenseForm(
            ownership = e.ownershipFor(accountType), ownershipBefore = e.ownershipFor(accountType),
            type = e.type, editing = e, amount = ExpenseDraftFormat.amount(e.amount), currency = e.currency, category = e.category,
            description = e.description, spentOn = runCatching { LocalDate.parse(e.spentOn) }.getOrNull(),
            merchant = e.merchant.orEmpty(), paymentMethod = e.paymentMethod.orEmpty(), taskId = e.taskId.orEmpty(),
        )

        fun forNew(currency: String, description: String = "", type: EntryType = EntryType.Expense, ownership: Ownership = Ownership.Personal) =
            ExpenseForm(type = type, currency = currency, description = description, ownership = ownership)
    }
}

object ExpenseDraftFormat { fun amount(v: Double) = formatAmountInput(v) }
