package co.tay.app.feature.capture

import co.tay.app.data.remote.dto.CandidateDeadline
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ScoredNumber
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Ownership
import co.tay.app.feature.admin.people.CelebrationKind
import co.tay.app.feature.celebrations.MyCelebrationRules
import co.tay.app.feature.expenses.ExpenseDraft
import co.tay.app.feature.expenses.ExpenseField
import co.tay.app.feature.expenses.ExpenseRules
import co.tay.app.feature.expenses.toDraft
import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Changing the kind of a captured item in the review (Task / Expense / Income / Birthday / Anniversary), the money draft rules and the summaries. */
class ReviewKindsTest {
    private val today = LocalDate.of(2026, 12, 4)
    private val ctx = KindContext(userId = "me", ownership = Ownership.Personal, currency = "INR", today = today, zone = ZoneId.of("UTC"))

    private fun taskCandidate(id: String = "t1", title: String = "Pay the electricity bill", due: String? = "2026-12-01T10:00:00Z", description: String? = "Before the cut-off") =
        TaskCandidate(id, "pay the electricity bill", actionItem = ScoredString(title, 0.9), description = description, deadline = CandidateDeadline(due, "dec 1", 0.9))
    private fun task(id: String = "t1", due: String? = "2026-12-01T10:00:00Z") = ReviewLogic.toDraft(taskCandidate(id, due = due), "me")
    private fun money(id: String = "e1", type: EntryType = EntryType.Expense) = ExpenseCandidate(
        id, "spent 450 on a cab", amount = ScoredNumber(450.0, 0.9), description = ScoredString("Cab to the client", 0.9), spentOn = ScoredString("2026-12-03", 0.9),
        merchant = "Uber", category = co.tay.app.data.remote.dto.ScoredExpenseCategory(ExpenseCategory.Travel, 0.9), type = type,
    ).toDraft(Ownership.Personal)
    private fun date(id: String = "d1", kind: String = "birthday") =
        MyCelebrationRules.fromCandidate(CelebrationCandidate(id, kind, "Priya", 3, 12, 1990, "send a gift", 0.9, "priya's birthday is 12 march"), 0)

    private fun drafts(tasks: List<CandidateDraft> = emptyList(), expenses: List<ExpenseDraft> = emptyList(), dates: List<co.tay.app.feature.celebrations.CelebrationDraft> = emptyList()) = ReviewDrafts(tasks, expenses, dates)

    // ---------------------------------------------------------------- task -> other kinds

    @Test fun `a task becomes an expense - the title is the description, the amount is blank and the source text stays`() {
        val r = ReviewKinds.change(drafts(tasks = listOf(task())), "t1", ItemKind.Expense, ctx)
        assertTrue(r.tasks.isEmpty()); assertTrue(r.dates.isEmpty())
        val x = r.expenses.single()
        assertEquals("t1", x.candidateId) // same id: the footer links and the transcript still find it
        assertEquals("Pay the electricity bill", x.description)
        assertEquals("", x.amount)
        assertEquals("pay the electricity bill", x.sourceText)
        assertEquals(EntryType.Expense, x.type); assertEquals(Ownership.Personal, x.ownership)
        assertEquals(ExpenseCategory.Other, x.category)
        assertEquals("INR", x.currency)
        assertTrue(x.converted)
        // the task's deadline (a past day) is a usable date; the amount still has to be typed
        assertEquals("2026-12-01", x.spentOn)
        assertEquals(setOf(ExpenseField.Amount), x.issues.keys)
    }

    @Test fun `a task with no date or a future date gives a money entry with a blank date`() {
        val none = ReviewKinds.change(drafts(tasks = listOf(task(due = null))), "t1", ItemKind.Income, ctx).expenses.single()
        assertEquals("", none.spentOn); assertEquals(EntryType.Income, none.type)
        assertEquals(setOf(ExpenseField.Amount, ExpenseField.SpentOn), none.issues.keys)
        val future = ReviewKinds.change(drafts(tasks = listOf(task(due = "2026-12-20T10:00:00Z"))), "t1", ItemKind.Expense, ctx).expenses.single()
        assertEquals("", future.spentOn)
    }

    @Test fun `a task becomes a birthday - the title is the name, the due day is the day and month`() {
        val r = ReviewKinds.change(drafts(tasks = listOf(task())), "t1", ItemKind.Birthday, ctx)
        val d = r.dates.single()
        assertEquals("t1", d.candidateId); assertEquals(CelebrationKind.Birthday, d.kind)
        assertEquals("Pay the electricity bill", d.name)
        assertEquals("1", d.day); assertEquals(12, d.month); assertEquals("", d.year)
        assertEquals("Before the cut-off", d.note); assertEquals("pay the electricity bill", d.heard)
        assertTrue(d.converted)
        assertTrue(r.tasks.isEmpty())
    }

    @Test fun `a task with no deadline becomes an anniversary with the day and month left to fill in`() {
        val d = ReviewKinds.change(drafts(tasks = listOf(task(due = null))), "t1", ItemKind.Anniversary, ctx).dates.single()
        assertEquals(CelebrationKind.Anniversary, d.kind); assertEquals("", d.day); assertNull(d.month)
        assertTrue(MyCelebrationRules.issues(d).keys.containsAll(setOf("month", "day")))
    }

    @Test fun `a long title is shortened to fit the date name and money description`() {
        val long = ReviewLogic.toDraft(taskCandidate(title = "w".repeat(200)), "me")
        assertTrue(ReviewKinds.change(drafts(tasks = listOf(long)), "t1", ItemKind.Expense, ctx).expenses.single().description.length <= ReviewKinds.MAX_DESCRIPTION)
    }

    // ---------------------------------------------------------------- money -> other kinds

    @Test fun `an expense becomes a task - the description is the title, the quote stays, nothing is guessed`() {
        val r = ReviewKinds.change(drafts(expenses = listOf(money())), "e1", ItemKind.Task, ctx)
        assertTrue(r.expenses.isEmpty())
        val t = r.tasks.single()
        assertEquals("e1", t.candidateId); assertEquals("Cab to the client", t.title)
        assertEquals("spent 450 on a cab", t.sourceText)
        assertEquals("Uber", t.description) // the merchant is kept as the task's notes
        assertNull(t.dueAt); assertTrue(t.deadlineConfirmed) // no deadline is a valid answer, so nothing blocks the save
        assertEquals(listOf("me"), t.assigneeIds)
        assertTrue(t.converted)
        assertTrue(ReviewLogic.issues(r.tasks, r.expenses).isEmpty())
    }

    @Test fun `an expense becomes a birthday with the description as the name`() {
        val d = ReviewKinds.change(drafts(expenses = listOf(money())), "e1", ItemKind.Birthday, ctx).dates.single()
        assertEquals("Cab to the client", d.name); assertEquals("", d.day); assertNull(d.month); assertEquals("Uber", d.note)
    }

    @Test fun `expense and income switch in place and keep everything the user typed`() {
        val typed = money().copy(amount = "450", ownership = Ownership.Organizational, merchant = "Uber", category = ExpenseCategory.Travel)
        val income = ReviewKinds.change(drafts(expenses = listOf(typed)), "e1", ItemKind.Income, ctx).expenses.single()
        assertEquals(EntryType.Income, income.type)
        assertEquals("450", income.amount); assertEquals(Ownership.Organizational, income.ownership); assertEquals("Uber", income.merchant)
        assertEquals(ExpenseCategory.Other, income.category) // Travel does not exist for income
        assertFalse(income.converted) // still the assistant's money entry, only the type was corrected
        assertTrue(ExpenseField.Type in income.corrections)
        // the link to the extraction is kept for a type correction
        assertEquals(listOf("type"), income.extractionLink("x1")!!.corrections)
        val back = ReviewKinds.change(drafts(expenses = listOf(income)), "e1", ItemKind.Expense, ctx).expenses.single()
        assertEquals(EntryType.Expense, back.type)
    }

    @Test fun `a category valid on both sides is kept when the type changes`() {
        val other = money().copy(category = ExpenseCategory.Other)
        assertEquals(ExpenseCategory.Other, ReviewKinds.change(drafts(expenses = listOf(other)), "e1", ItemKind.Income, ctx).expenses.single().category)
        val salary = money(type = EntryType.Income).copy(category = ExpenseCategory.Salary)
        assertEquals(ExpenseCategory.Other, ReviewKinds.change(drafts(expenses = listOf(salary)), "e1", ItemKind.Expense, ctx).expenses.single().category)
    }

    // ---------------------------------------------------------------- dates -> other kinds

    @Test fun `birthday and anniversary switch in place`() {
        val r = ReviewKinds.change(drafts(dates = listOf(date())), "d1", ItemKind.Anniversary, ctx).dates.single()
        assertEquals(CelebrationKind.Anniversary, r.kind); assertEquals("Priya", r.name); assertEquals(3, r.month); assertEquals("12", r.day); assertEquals("1990", r.year)
        assertFalse(r.converted)
    }

    @Test fun `a date becomes a task titled with its kind and name, keeping the quote and note`() {
        val t = ReviewKinds.change(drafts(dates = listOf(date())), "d1", ItemKind.Task, ctx).tasks.single()
        assertEquals("Birthday: Priya", t.title); assertEquals("send a gift", t.description); assertEquals("priya's birthday is 12 march", t.sourceText)
        val a = ReviewKinds.change(drafts(dates = listOf(date(kind = "anniversary"))), "d1", ItemKind.Task, ctx).tasks.single()
        assertEquals("Anniversary: Priya", a.title)
    }

    @Test fun `a date becomes income with a blank amount and date`() {
        val x = ReviewKinds.change(drafts(dates = listOf(date())), "d1", ItemKind.Income, ctx).expenses.single()
        assertEquals("Priya", x.description); assertEquals("", x.amount); assertEquals("", x.spentOn); assertEquals(EntryType.Income, x.type)
    }

    // ---------------------------------------------------------------- guards

    @Test fun `the same kind or an unknown id changes nothing`() {
        val d = drafts(tasks = listOf(task()), expenses = listOf(money()), dates = listOf(date()))
        assertEquals(d, ReviewKinds.change(d, "t1", ItemKind.Task, ctx))
        assertEquals(d, ReviewKinds.change(d, "e1", ItemKind.Expense, ctx))
        assertEquals(d, ReviewKinds.change(d, "d1", ItemKind.Birthday, ctx))
        assertEquals(d, ReviewKinds.change(d, "nope", ItemKind.Income, ctx))
    }

    @Test fun `other items stay untouched and the include choice travels with the item`() {
        val d = drafts(tasks = listOf(task("t1"), task("t2").copy(include = false)), expenses = listOf(money("e1")))
        val r = ReviewKinds.change(d, "t2", ItemKind.Income, ctx)
        assertEquals(listOf("t1"), r.tasks.map { it.candidateId })
        assertEquals(listOf("e1", "t2"), r.expenses.map { it.candidateId })
        assertFalse(r.expenses.last().include)
        assertEquals(d.expenses.first(), r.expenses.first())
    }

    @Test fun `converting there and back never duplicates or loses an item`() {
        var d = drafts(tasks = listOf(task()))
        for (k in listOf(ItemKind.Expense, ItemKind.Birthday, ItemKind.Income, ItemKind.Task, ItemKind.Anniversary, ItemKind.Task)) {
            d = ReviewKinds.change(d, "t1", k, ctx)
            assertEquals(1, d.tasks.size + d.expenses.size + d.dates.size)
            assertEquals(k, ReviewKinds.kindOf(d, "t1"))
        }
    }

    @Test fun `the new ownership default is the account types`() {
        val business = ctx.copy(ownership = Ownership.Organizational)
        assertEquals(Ownership.Organizational, ReviewKinds.change(drafts(tasks = listOf(task())), "t1", ItemKind.Expense, business).expenses.single().ownership)
    }

    // ---------------------------------------------------------------- money draft validation

    @Test fun `a money draft needs an amount, a description and a date that is not in the future`() {
        val d = money().copy(amount = "", description = " ", spentOn = "")
        assertEquals(setOf(ExpenseField.Amount, ExpenseField.Description, ExpenseField.SpentOn), d.issues.keys)
        assertTrue(money().copy(amount = "1,250.50").issues.isEmpty())
        assertEquals(setOf(ExpenseField.SpentOn), money().copy(spentOn = LocalDate.now().plusDays(3).toString()).issues.keys)
        assertEquals(1250.5, ExpenseRules.parseAmount("1,250.50")!!, 0.0)
    }

    @Test fun `review issues name income and expense separately`() {
        val issues = ReviewLogic.issues(emptyList(), listOf(money("e1").copy(amount = ""), money("e2", EntryType.Income).copy(amount = "")))
        assertTrue(issues[0].label.startsWith("Expense 1: ")); assertTrue(issues[1].label.startsWith("Income 2: "))
    }

    @Test fun `the candidate keeps what the assistant heard and falls back to the default ownership`() {
        val said = ExpenseCandidate("e1", amount = ScoredNumber(5.0, 1.0), type = EntryType.Income, ownership = Ownership.Organizational).toDraft(Ownership.Personal)
        assertEquals(EntryType.Income, said.type); assertEquals(Ownership.Organizational, said.ownership)
        val silent = ExpenseCandidate("e2", amount = ScoredNumber(5.0, 1.0)).toDraft(Ownership.Organizational)
        assertEquals(EntryType.Expense, silent.type); assertEquals(Ownership.Organizational, silent.ownership)
        // an income candidate never keeps an expense-only category
        val odd = ExpenseCandidate("e3", category = co.tay.app.data.remote.dto.ScoredExpenseCategory(ExpenseCategory.Fuel, 1.0), type = EntryType.Income).toDraft()
        assertEquals(ExpenseCategory.Other, odd.category)
    }

    // ---------------------------------------------------------------- feedback / edit count

    @Test fun `a converted item is reported as not accepted and counts as an edit`() {
        val converted = ReviewKinds.change(drafts(tasks = listOf(task())), "t1", ItemKind.Expense, ctx).expenses.single()
        val f = ReviewLogic.feedback("x1", emptyList(), listOf(converted)).single()
        assertFalse(f.accepted)
        assertEquals(1, ReviewLogic.editCount(emptyList(), listOf(converted)))
        assertNull(converted.extractionLink("x1")) // never suggested as money: no link
        val asTask = ReviewKinds.change(drafts(expenses = listOf(money())), "e1", ItemKind.Task, ctx).tasks.single()
        assertNull(ReviewLogic.toCreateRequest(asTask, "x1", CaptureSource.Text, "me").extraction)
        assertEquals("x1", ReviewLogic.toCreateRequest(task(), "x1", CaptureSource.Text, "me").extraction!!.extractionId)
    }

    // ---------------------------------------------------------------- summaries and destinations

    @Test fun `the summary counts income and each ownership`() {
        fun m(t: EntryType, o: Ownership) = MoneyKind(t, o)
        assertEquals("0 tasks", detailedSummary(0, emptyList(), 0))
        assertEquals("1 task", detailedSummary(1, emptyList(), 0))
        assertEquals("1 personal expense", detailedSummary(0, listOf(m(EntryType.Expense, Ownership.Personal)), 0))
        assertEquals("2 organizational income", detailedSummary(0, listOf(m(EntryType.Income, Ownership.Organizational), m(EntryType.Income, Ownership.Organizational)), 0))
        assertEquals("2 personal expenses", detailedSummary(0, List(2) { m(EntryType.Expense, Ownership.Personal) }, 0))
        assertEquals(
            "2 tasks, 1 personal expense, 1 organizational expense, 1 personal income & 3 dates",
            detailedSummary(2, listOf(m(EntryType.Income, Ownership.Personal), m(EntryType.Expense, Ownership.Organizational), m(EntryType.Expense, Ownership.Personal)), 3),
        )
    }

    @Test fun `the readout and the old summary still work`() {
        assertEquals("2 tasks, 1 expense & 1 date", reviewSummary(2, 1, 1))
        val text = ReviewLogic.readout(emptyList(), listOf(money("e1", EntryType.Income).copy(amount = "500", ownership = Ownership.Organizational)), emptyList()) { "x" }
        assertTrue("I found 1 organizational income." in text); assertTrue("Income 1: Cab to the client, 500 INR, organizational." in text)
    }

    @Test fun `destinations list where each saved item went`() {
        assertEquals(emptyList<Destination>(), Destination.of(0, 0, 0))
        assertEquals(listOf(Destination.Tasks), Destination.of(2, 0, 0))
        assertEquals(listOf(Destination.Accounts), Destination.of(0, 3, 0))
        assertEquals(listOf(Destination.Dates), Destination.of(0, 0, 1))
        assertEquals(listOf(Destination.Tasks, Destination.Accounts, Destination.Dates), Destination.of(1, 1, 1))
        assertEquals(Destination.Accounts, ItemKind.Income.destination); assertEquals(Destination.Accounts, ItemKind.Expense.destination)
        assertEquals(Destination.Dates, ItemKind.Anniversary.destination); assertEquals(Destination.Tasks, ItemKind.Task.destination)
    }
}
