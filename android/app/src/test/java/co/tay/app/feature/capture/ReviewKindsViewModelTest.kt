package co.tay.app.feature.capture

import co.tay.app.core.common.ApiError
import co.tay.app.core.common.AppResult
import co.tay.app.core.common.ErrorKind
import co.tay.app.core.network.TayJson
import co.tay.app.core.session.SessionManager
import co.tay.app.core.voice.SpeechOutput
import co.tay.app.core.voice.VoiceFactory
import co.tay.app.data.remote.dto.CelebrationCandidate
import co.tay.app.data.remote.dto.CreateExpenseRequest
import co.tay.app.data.remote.dto.CreateTaskRequest
import co.tay.app.data.remote.dto.ExpenseCandidate
import co.tay.app.data.remote.dto.ExtractResponse
import co.tay.app.data.remote.dto.MyCelebration
import co.tay.app.data.remote.dto.SaveCelebrationRequest
import co.tay.app.data.remote.dto.ScoredNumber
import co.tay.app.data.remote.dto.ScoredString
import co.tay.app.data.remote.dto.TaskCandidate
import co.tay.app.domain.model.AccountType
import co.tay.app.domain.model.EntryType
import co.tay.app.domain.model.Expense
import co.tay.app.domain.model.ExpenseCategory
import co.tay.app.domain.model.Organization
import co.tay.app.domain.model.Ownership
import co.tay.app.domain.model.Task
import co.tay.app.domain.model.User
import co.tay.app.domain.repository.AiRepository
import co.tay.app.domain.repository.CelebrationRepository
import co.tay.app.domain.repository.ExpenseRepository
import co.tay.app.domain.repository.LookupRepository
import co.tay.app.domain.repository.QueuedResult
import co.tay.app.domain.repository.TaskRepository
import co.tay.app.feature.expenses.ExpenseField
import co.tay.app.testutil.FakeNetworkMonitor
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** The review screen's view model with smart capture: kinds, money with ownership, income, destinations and safe retries. */
@OptIn(ExperimentalCoroutinesApi::class)
class ReviewKindsViewModelTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val session = ReviewSession(TayJson)
    private val tasks = mockk<TaskRepository>()
    private val expenses = mockk<ExpenseRepository>()
    private val celebrations = mockk<CelebrationRepository>()
    private val ai = mockk<AiRepository>(relaxed = true)
    private val created = mutableListOf<CreateTaskRequest>()
    private val money = mutableListOf<Pair<CreateExpenseRequest, EntryType>>()
    private val dates = mutableListOf<SaveCelebrationRequest>()
    private var queueMoney = false
    private var failMoneyOnce: String? = null

    private fun vm(type: AccountType = AccountType.Individual): ReviewViewModel {
        val lookup = mockk<LookupRepository>(relaxed = true) {
            every { categories } returns MutableStateFlow(emptyList())
            every { people } returns MutableStateFlow(emptyList())
        }
        val auth = mockk<SessionManager> {
            every { currentUser } returns User(id = "me", name = "Me", email = "m@x.in", accountType = type)
            every { organizationFlow } returns MutableStateFlow<Organization?>(null)
        }
        val output = mockk<SpeechOutput>(relaxed = true) {
            every { speaking } returns MutableStateFlow(false)
            every { notice } returns MutableStateFlow(null)
        }
        val voice = mockk<VoiceFactory> { every { speechOutput() } returns output }
        return ReviewViewModel(session, tasks, expenses, celebrations, ai, lookup, auth, mockk<co.tay.app.core.datastore.UserPreferences>(relaxed = true), FakeNetworkMonitor(true), voice, CoroutineScope(SupervisorJob() + dispatcher))
    }

    @Before fun setUp() {
        Dispatchers.setMain(dispatcher)
        coEvery { tasks.create(any()) } answers {
            val r = firstArg<CreateTaskRequest>(); created += r
            AppResult.Success(QueuedResult(Task(id = "srv-${created.size}", title = r.title), queued = false))
        }
        coEvery { expenses.create(any(), any()) } answers {
            val r = firstArg<CreateExpenseRequest>(); val t = secondArg<EntryType>()
            if (failMoneyOnce == r.description) { failMoneyOnce = null; money += r to t; return@answers AppResult.Failure(ApiError(ErrorKind.Validation, "Income is not available", fields = mapOf("amount" to "Too big"))) }
            money += r to t
            AppResult.Success(QueuedResult(Expense(id = "x-${money.size}", type = t, ownership = r.ownership, amount = r.amount, currency = r.currency ?: "INR", description = r.description, category = r.category), queued = queueMoney))
        }
        coEvery { celebrations.create(any()) } answers {
            val r = firstArg<SaveCelebrationRequest>(); dates += r
            AppResult.Success(MyCelebration(id = "cel-${dates.size}", kind = r.kind, name = r.name, month = r.month, day = r.day, source = r.source))
        }
        coEvery { ai.feedback(any()) } returns AppResult.Success(Unit)
    }

    @After fun tearDown() { Dispatchers.resetMain() }

    private fun task(id: String, title: String) = TaskCandidate(id, title.lowercase(), actionItem = ScoredString(title, 0.9))
    private fun exp(id: String, desc: String, type: EntryType = EntryType.Expense, ownership: Ownership? = null) =
        ExpenseCandidate(id, desc.lowercase(), amount = ScoredNumber(450.0, 0.9), description = ScoredString(desc, 0.9), spentOn = ScoredString("2026-12-03", 0.9), type = type, ownership = ownership)
    private fun date(id: String) = CelebrationCandidate(id, "birthday", "Priya", 3, 12, null, null, 0.9, "priya birthday 12 march")

    private fun open(tasks: List<TaskCandidate> = emptyList(), money: List<ExpenseCandidate> = emptyList(), dates: List<CelebrationCandidate> = emptyList()) =
        session.open(ReviewPayload(ExtractResponse(extractionId = "ex-1", candidates = tasks, expenses = money, celebrations = dates), "t", "en-IN", CaptureSource.Text))

    // ---------------------------------------------------------------- loading

    @Test fun `money cards start from what was heard, else from the account type`() {
        open(money = listOf(exp("e1", "Salary", EntryType.Income, Ownership.Organizational), exp("e2", "Cab")))
        val personal = vm().state.value
        assertEquals(Ownership.Personal, personal.defaultOwnership)
        assertEquals(listOf(Ownership.Organizational, Ownership.Personal), personal.expenses.map { it.ownership })
        assertEquals(listOf(EntryType.Income, EntryType.Expense), personal.expenses.map { it.type })
        val business = vm(AccountType.Business).state.value
        assertEquals(Ownership.Organizational, business.defaultOwnership)
        assertEquals(listOf(Ownership.Organizational, Ownership.Organizational), business.expenses.map { it.ownership })
        assertEquals("1 organizational expense & 1 organizational income", business.selectedSummary)
    }

    // ---------------------------------------------------------------- changing the kind

    @Test fun `a task is turned into income, the amount is typed and it is saved to income with its ownership`() {
        open(tasks = listOf(task("t1", "Client paid the invoice")))
        val v = vm()
        v.changeKind("t1", ItemKind.Income)
        var s = v.state.value
        assertTrue(s.candidates.isEmpty()); assertEquals(1, s.expenses.size)
        assertEquals(EntryType.Income, s.expenses.single().type)
        // blank amount and date block the save, with a message that names income
        v.save()
        s = v.state.value
        assertEquals(ReviewStatus.Review, s.status); assertTrue(s.issues.single().label.startsWith("Income 1: "))
        assertTrue(money.isEmpty() && created.isEmpty())
        v.editExpense("t1", ExpenseField.Amount) { it.copy(amount = "5,000") }
        v.editExpense("t1", ExpenseField.SpentOn) { it.copy(spentOn = "2026-12-03") }
        v.editExpense("t1", ExpenseField.Ownership) { it.copy(ownership = Ownership.Organizational) }
        v.editExpense("t1", ExpenseField.Category) { it.copy(category = ExpenseCategory.Business) }
        v.save()
        s = v.state.value
        assertEquals(ReviewStatus.Done, s.status)
        val (req, type) = money.single()
        assertEquals(EntryType.Income, type)
        assertEquals(5000.0, req.amount, 0.0); assertEquals(Ownership.Organizational, req.ownership); assertEquals(ExpenseCategory.Business, req.category)
        assertEquals("Client paid the invoice", req.description)
        assertNull(req.extraction) // it was never suggested as money
        assertEquals("text", req.source.name.lowercase())
        assertEquals(EntryType.Income, s.savedExpenses.single().type); assertEquals(Ownership.Organizational, s.savedExpenses.single().ownership)
        assertEquals("1 organizational income", s.savedSummary)
        assertEquals(Destination.Accounts, s.autoDestination)
        // the assistant's suggestion for that candidate was wrong: reported as not accepted
        coVerify(exactly = 1) { ai.feedback(match { it.candidateId == "t1" && !it.accepted }) }
    }

    @Test fun `expense and income switch in place on the card`() {
        open(money = listOf(exp("e1", "Cab to the airport")))
        val v = vm()
        v.changeKind("e1", ItemKind.Income)
        assertEquals(EntryType.Income, v.state.value.expenses.single().type)
        assertEquals(ExpenseCategory.Other, v.state.value.expenses.single().category)
        v.changeKind("e1", ItemKind.Expense)
        assertEquals(EntryType.Expense, v.state.value.expenses.single().type)
        assertEquals(1, v.state.value.editCount)
    }

    @Test fun `a task can be turned into a birthday and saved to my dates`() {
        open(tasks = listOf(task("t1", "Priya")))
        val v = vm()
        v.changeKind("t1", ItemKind.Birthday)
        assertEquals(1, v.state.value.celebrations.size)
        // the month and day are not known: the save is blocked until they are filled in
        v.save()
        assertEquals(ReviewStatus.Review, v.state.value.status); assertTrue(dates.isEmpty())
        v.editCelebration("t1") { it.copy(day = "12", month = 3) }
        v.save()
        assertEquals(ReviewStatus.Done, v.state.value.status)
        assertEquals("Priya", dates.single().name)
        assertEquals(Destination.Dates, v.state.value.autoDestination)
    }

    @Test fun `saved items and a save in progress cannot be converted`() {
        open(tasks = listOf(task("t1", "First")), money = listOf(exp("e1", "Cab")))
        val v = vm()
        v.save()
        assertEquals(ReviewStatus.Done, v.state.value.status)
        v.changeKind("t1", ItemKind.Expense); v.changeKind("e1", ItemKind.Task)
        assertEquals(1, v.state.value.candidates.size); assertEquals(1, v.state.value.expenses.size)
    }

    // ---------------------------------------------------------------- saving money

    @Test fun `expenses and income are posted with their type and ownership`() {
        open(money = listOf(exp("e1", "Cab", EntryType.Expense, Ownership.Personal), exp("e2", "Salary", EntryType.Income, Ownership.Organizational).copy(category = co.tay.app.data.remote.dto.ScoredExpenseCategory(ExpenseCategory.Salary, 0.9))))
        val v = vm()
        v.save()
        assertEquals(listOf(EntryType.Expense, EntryType.Income), money.map { it.second })
        assertEquals(listOf(Ownership.Personal, Ownership.Organizational), money.map { it.first.ownership })
        assertEquals("ex-1", money[0].first.extraction?.extractionId) // the assistant's own money entries keep the link
        assertEquals(ExpenseCategory.Salary, money[1].first.category)
        assertEquals("1 personal expense & 1 organizational income", v.state.value.savedSummary)
        assertEquals(Destination.Accounts, v.state.value.autoDestination)
    }

    @Test fun `a failed money card keeps the saved ones, shows its error and a retry reuses its key and never doubles anything`() {
        open(tasks = listOf(task("t1", "Call the bank")), money = listOf(exp("e1", "Cab"), exp("e2", "Lunch")))
        failMoneyOnce = "Lunch"
        val v = vm()
        v.save()
        var s = v.state.value
        assertEquals(ReviewStatus.Review, s.status)
        assertEquals("Too big", s.expenseErrors["e2"]?.get("amount"))
        assertEquals(listOf("e1"), s.savedExpenses.map { it.candidateId })
        assertEquals("srv-1", s.candidates.single().savedTaskId)
        coVerify(exactly = 0) { ai.feedback(any()) }
        val firstKey = money.last().first.clientId
        v.save()
        s = v.state.value
        assertEquals(ReviewStatus.Done, s.status)
        assertEquals(1, created.size) // the task was not created again
        assertEquals(listOf("Cab", "Lunch", "Lunch"), money.map { it.first.description }) // Cab once, Lunch failed then retried
        assertEquals(firstKey, money.last().first.clientId) // same idempotency key on the retry
        assertEquals(2, s.savedExpenses.size)
    }

    @Test fun `different cards never share an idempotency key`() {
        open(money = listOf(exp("e1", "Cab"), exp("e2", "Lunch")))
        vm().save()
        assertEquals(2, money.map { it.first.clientId }.toSet().size)
    }

    // ---------------------------------------------------------------- where it went

    @Test fun `everything in one place goes straight there, several places show a button each`() {
        open(tasks = listOf(task("t1", "Call")))
        val onlyTasks = vm(); onlyTasks.save()
        assertEquals(Destination.Tasks, onlyTasks.state.value.autoDestination)
        onlyTasks.destinationHandled()
        assertNull(onlyTasks.state.value.autoDestination) // coming back to the done screen never bounces out again

        session.clear()
        open(tasks = listOf(task("t1", "Call")), money = listOf(exp("e1", "Cab")), dates = listOf(date("d1")))
        val mixed = vm(); mixed.save()
        val s = mixed.state.value
        assertEquals(ReviewStatus.Done, s.status)
        assertEquals(listOf(Destination.Tasks, Destination.Accounts, Destination.Dates), s.destinations)
        assertNull(s.autoDestination)
        assertEquals("1 task, 1 personal expense & 1 date", s.savedSummary)
    }

    @Test fun `something waiting to sync keeps the done screen so it can say so`() {
        queueMoney = true
        open(money = listOf(exp("e1", "Cab")))
        val v = vm(); v.save()
        assertEquals(1, v.state.value.queuedSaves)
        assertNull(v.state.value.autoDestination)
        assertEquals(listOf(Destination.Accounts), v.state.value.destinations)
    }

    @Test fun `nothing is saved before the user confirms and discarding keeps the account default`() {
        open(tasks = listOf(task("t1", "Call")), money = listOf(exp("e1", "Cab")))
        val v = vm(AccountType.Business)
        v.changeKind("t1", ItemKind.Expense)
        assertTrue(created.isEmpty() && money.isEmpty() && dates.isEmpty())
        v.discard()
        assertEquals(ReviewStatus.Empty, v.state.value.status)
        assertEquals(Ownership.Organizational, v.state.value.defaultOwnership)
    }
}
