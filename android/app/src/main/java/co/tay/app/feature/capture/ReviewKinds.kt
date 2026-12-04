package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ScoredPriority
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Ownership
import co.tay.app.domain.model.Priority
import co.tay.app.domain.model.TaskKind
import co.tay.app.feature.admin.people.CelebrationKind
import co.tay.app.feature.celebrations.CelebrationDraft
import co.tay.app.feature.celebrations.MyCelebrationRules
import co.tay.app.feature.expenses.ExpenseDraft
import co.tay.app.feature.expenses.ExpenseField
import java.time.LocalDate
import java.time.ZoneId

/** What a captured item can be filed as. Every card of the review lets the user switch between these. */
enum class ItemKind(val label: String) {
    Task("Task"), Expense("Expense"), Income("Income"), Birthday("Birthday"), Anniversary("Anniversary");

    val isMoney: Boolean get() = this == Expense || this == Income

    /** Where an item of this kind ends up once saved. */
    val destination: Destination get() = when (this) { Task -> Destination.Tasks; Expense, Income -> Destination.Accounts; Birthday, Anniversary -> Destination.Dates }

    val entryType: EntryType? get() = when (this) { Expense -> EntryType.Expense; Income -> EntryType.Income; else -> null }

    companion object {
        fun of(type: EntryType) = if (type == EntryType.Income) Income else Expense
        fun of(kind: CelebrationKind) = if (kind == CelebrationKind.Anniversary) Anniversary else Birthday
    }
}

/** The three places a saved item can land: the Tasks list, Accounts (expenses and income) and "My dates" (Birthdays & anniversaries). */
enum class Destination(val label: String) {
    Tasks("Tasks"), Accounts("Accounts"), Dates("Birthdays & anniversaries");

    companion object {
        /** The destinations that received something, in a fixed order. */
        fun of(tasks: Int, money: Int, dates: Int): List<Destination> =
            listOfNotNull(Tasks.takeIf { tasks > 0 }, Accounts.takeIf { money > 0 }, Dates.takeIf { dates > 0 })
    }
}

/** The three lists of the review, kept together so a kind change can move an item from one to another. */
data class ReviewDrafts(
    val tasks: List<CandidateDraft>,
    val expenses: List<ExpenseDraft>,
    val dates: List<CelebrationDraft>,
)

/** What a conversion needs to know about the user and the moment. */
data class KindContext(
    val userId: String,
    /** Individual accounts file a task as Individual or Organizational; the review's current default. */
    val taskKind: TaskKind = TaskKind.Individual,
    /** The account type's default ("personal" for individuals, "organizational" for business). */
    val ownership: Ownership = Ownership.Personal,
    val currency: String = "INR",
    val today: LocalDate = LocalDate.now(),
    val zone: ZoneId = ZoneId.systemDefault(),
)

/**
 * Turning one captured item into another kind ("it's not a task, it's an expense"). The words are kept (a task's title becomes a
 * money entry's description or a date's name), the source text stays, and anything the old kind cannot tell stays blank: a money
 * entry made from a task has no amount, a date made from an expense has no day. Nothing is guessed. Pure, so it is unit tested.
 */
object ReviewKinds {
    fun kindOf(@Suppress("UNUSED_PARAMETER") c: CandidateDraft) = ItemKind.Task
    fun kindOf(x: ExpenseDraft) = ItemKind.of(x.type)
    fun kindOf(d: CelebrationDraft) = ItemKind.of(d.kind)

    /** The kind of the item with [id], or null when there is none. */
    fun kindOf(d: ReviewDrafts, id: String): ItemKind? =
        d.tasks.firstOrNull { it.candidateId == id }?.let { t -> kindOf(t) }
            ?: d.expenses.firstOrNull { it.candidateId == id }?.let { x -> kindOf(x) }
            ?: d.dates.firstOrNull { it.candidateId == id }?.let { c -> kindOf(c) }

    /** What an item says, whatever it is: the words of its title, description or name; the assistant's quote when those are empty. */
    private data class Core(val id: String, val include: Boolean, val text: String, val sourceText: String, val note: String, val date: LocalDate?, val day: Int?, val month: Int?)

    private fun CandidateDraft.core(zone: ZoneId): Core {
        val due = ReviewLogic.parse(dueAt)?.atZone(zone)?.toLocalDate()
        return Core(candidateId, include, title.trim().ifBlank { sourceText.trim() }, sourceText, description.trim(), due, due?.dayOfMonth, due?.monthValue)
    }

    private fun ExpenseDraft.core() = Core(
        candidateId, include, description.trim().ifBlank { sourceText.trim() }, sourceText, merchant.trim(),
        runCatching { LocalDate.parse(spentOn) }.getOrNull(), null, null,
    )

    private fun CelebrationDraft.core() = Core(
        candidateId, include, name.trim().ifBlank { heard.trim() }, heard, note.trim(), null, day.trim().toIntOrNull(), month,
    )

    private fun Core.toTask(ctx: KindContext, from: ItemKind): CandidateDraft {
        // A date or an expense has no action: "Birthday: Priya" tells the user what the task is about.
        val title = (if (from == ItemKind.Birthday || from == ItemKind.Anniversary) "${from.label}: $text" else text).take(ReviewLogic.MAX_TITLE)
        val candidate = TaskCandidate(
            candidateId = id, sourceText = sourceText,
            actionItem = ScoredString(title, 1.0), description = note.ifEmpty { null },
            deadline = CandidateDeadline(confidence = 1.0), priority = ScoredPriority(Priority.Medium, 1.0),
        )
        return ReviewLogic.toDraft(candidate, ctx.userId, ctx.taskKind).copy(include = include, converted = true)
    }

    private fun Core.toMoney(ctx: KindContext, type: EntryType): ExpenseDraft = ExpenseDraft(
        candidateId = id, include = include, sourceText = sourceText,
        amount = "", currency = ctx.currency, category = ExpenseCategory.Other, description = text.take(MAX_DESCRIPTION),
        // The date stays blank unless the old item had one the entry can use (nothing in the future).
        spentOn = date?.takeIf { !it.isAfter(ctx.today) }?.toString().orEmpty(),
        original = ExpenseCandidate(candidateId = id, sourceText = sourceText, type = type),
        type = type, ownership = ctx.ownership, converted = true,
    )

    private fun Core.toDate(kind: CelebrationKind) = CelebrationDraft(
        candidateId = id, kind = kind, name = text.take(MyCelebrationRules.MAX_NAME),
        day = day?.toString().orEmpty(), month = month, note = note.take(MyCelebrationRules.MAX_NOTE),
        include = include, source = "ai", heard = sourceText, converted = true,
    )

    /**
     * Files the item with [id] as [to]. Expense ⇄ Income and Birthday ⇄ Anniversary change the item in place (nothing else is
     * lost); every other change moves it to the list of its new kind, keeping its id, so the footer's "go to" links still find it.
     * An unknown id, or the kind the item already has, changes nothing.
     */
    fun change(d: ReviewDrafts, id: String, to: ItemKind, ctx: KindContext): ReviewDrafts {
        val from = kindOf(d, id) ?: return d
        if (from == to) return d
        if (from.isMoney && to.isMoney) {
            val type = to.entryType ?: return d
            return d.copy(expenses = d.expenses.map { if (it.candidateId == id) it.edited(ExpenseField.Type) { x -> x.withType(type) } else it })
        }
        val birthdayAnniversary = (from == ItemKind.Birthday || from == ItemKind.Anniversary) && (to == ItemKind.Birthday || to == ItemKind.Anniversary)
        if (birthdayAnniversary) {
            val kind = if (to == ItemKind.Anniversary) CelebrationKind.Anniversary else CelebrationKind.Birthday
            return d.copy(dates = d.dates.map { if (it.candidateId == id) it.copy(kind = kind) else it })
        }
        val core = d.tasks.firstOrNull { it.candidateId == id }?.core(ctx.zone)
            ?: d.expenses.firstOrNull { it.candidateId == id }?.core()
            ?: d.dates.firstOrNull { it.candidateId == id }?.core()
            ?: return d
        val rest = ReviewDrafts(d.tasks.filterNot { it.candidateId == id }, d.expenses.filterNot { it.candidateId == id }, d.dates.filterNot { it.candidateId == id })
        return when (to) {
            ItemKind.Task -> rest.copy(tasks = rest.tasks + core.toTask(ctx, from))
            ItemKind.Expense -> rest.copy(expenses = rest.expenses + core.toMoney(ctx, EntryType.Expense))
            ItemKind.Income -> rest.copy(expenses = rest.expenses + core.toMoney(ctx, EntryType.Income))
            ItemKind.Birthday -> rest.copy(dates = rest.dates + core.toDate(CelebrationKind.Birthday))
            ItemKind.Anniversary -> rest.copy(dates = rest.dates + core.toDate(CelebrationKind.Anniversary))
        }
    }

    const val MAX_DESCRIPTION = 200
}

/** One saved money entry, for the summaries: only what decides its wording. */
data class MoneyKind(val type: EntryType, val ownership: Ownership)

/**
 * "2 tasks, 1 personal expense, 1 organizational income & 1 date": like [reviewSummary], but money is told by type and ownership,
 * so income and each ownership show up in the counts of the header, the footer and the done screen.
 */
fun detailedSummary(tasks: Int, money: List<MoneyKind>, dates: Int): String {
    fun noun(n: Int, one: String, many: String) = "$n ${if (n == 1) one else many}"
    val parts = mutableListOf<String>()
    if (tasks > 0) parts += noun(tasks, "task", "tasks")
    for (type in listOf(EntryType.Expense, EntryType.Income)) for (o in listOf(Ownership.Personal, Ownership.Organizational)) {
        val n = money.count { it.type == type && it.ownership == o }
        if (n == 0) continue
        val word = if (type == EntryType.Income) "income" else "expense"
        parts += noun(n, "${o.wire} $word", "${o.wire} ${if (type == EntryType.Income) "income" else "expenses"}")
    }
    if (dates > 0) parts += noun(dates, "date", "dates")
    return when (parts.size) {
        0 -> "0 tasks"
        1 -> parts[0]
        else -> parts.dropLast(1).joinToString(", ") + " & " + parts.last()
    }
}

fun List<ExpenseDraft>.kinds() = map { MoneyKind(it.type, it.ownership) }
