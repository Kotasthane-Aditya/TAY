import test from 'node:test'
import assert from 'node:assert/strict'
import {
  captureCounts,
  categoryFor,
  countChips,
  countsSummary,
  dateFromSeed,
  decideRoute,
  destinationOf,
  destinationPath,
  filledFieldNames,
  formFillOf,
  guessAmount,
  guessPersonName,
  moneyDraftIssues,
  moneyFromSeed,
  nextOccurrenceYmd,
  ownershipSummary,
  parseAmountInput,
  readOwnership,
  readType,
  routeOfExtraction,
  sharedOwnership,
  singleDestination,
  switchMoneyType,
  taskFromSeed,
} from './smartCapture.ts'
import { defaultOwnership, filterEntriesLocally, organizationalOnly, OWNERSHIPS, ownershipOf, parseOwnershipFilter } from './accounts.ts'
import type { Expense } from '../types/models.ts'

// ---------- routing: (a) one task -> form, (b) anything else -> review, (c) nothing -> message ----------

test('exactly one task and nothing else fills the form', () => {
  assert.equal(decideRoute({ tasks: 1, money: 0, dates: 0 }), 'form')
})

test('anything else goes to the review screen', () => {
  assert.equal(decideRoute({ tasks: 0, money: 1, dates: 0 }), 'review')
  assert.equal(decideRoute({ tasks: 0, money: 0, dates: 1 }), 'review')
  assert.equal(decideRoute({ tasks: 2, money: 0, dates: 0 }), 'review')
  assert.equal(decideRoute({ tasks: 1, money: 1, dates: 0 }), 'review')
  assert.equal(decideRoute({ tasks: 1, money: 0, dates: 1 }), 'review')
  assert.equal(decideRoute({ tasks: 1, money: 2, dates: 1 }), 'review')
})

test('nothing recognised is its own route', () => {
  assert.equal(decideRoute({ tasks: 0, money: 0, dates: 0 }), 'none')
  assert.equal(routeOfExtraction({ candidates: [], expenses: [], celebrations: [] }), 'none')
  assert.equal(routeOfExtraction({ candidates: [] }), 'none')
})

test('routing reads an extraction response, tolerating missing lists (old servers)', () => {
  assert.equal(routeOfExtraction({ candidates: [{}] }), 'form')
  assert.equal(routeOfExtraction({ candidates: [{}], expenses: undefined, celebrations: undefined }), 'form')
  assert.equal(routeOfExtraction({ candidates: [], expenses: [{}] }), 'review')
  assert.equal(routeOfExtraction({ candidates: [{}], celebrations: [{}] }), 'review')
})

// ---------- counts and wording ----------

test('counts split money by type and ownership, dates by kind', () => {
  const c = captureCounts({
    tasks: 2,
    money: [
      { type: 'expense', ownership: 'personal' },
      { type: 'expense', ownership: 'organizational' },
      { type: 'income', ownership: 'organizational' },
      { ownership: 'personal' }, // a missing type is an expense
    ],
    dates: [{ kind: 'birthday' }, { kind: 'anniversary' }, { kind: 'birthday' }],
  })
  assert.deepEqual(c, { tasks: 2, expenses: 3, income: 1, birthdays: 2, anniversaries: 1, personal: 2, organizational: 2 })
})

test('the summary names every kind that was found, income included', () => {
  assert.equal(countsSummary(captureCounts({ tasks: 1, money: [{ type: 'expense' }, { type: 'income' }], dates: [] })), '1 task, 1 expense & 1 income')
  assert.equal(countsSummary(captureCounts({ tasks: 0, money: [], dates: [{ kind: 'birthday' }] })), '1 birthday')
  assert.equal(countsSummary(captureCounts({ tasks: 2, money: [], dates: [{ kind: 'anniversary' }, { kind: 'anniversary' }] })), '2 tasks & 2 anniversaries')
  assert.equal(countsSummary(captureCounts({ tasks: 0, money: [], dates: [] })), '')
})

test('chips appear only for found kinds, in a fixed order, with counts', () => {
  const chips = countChips(captureCounts({ tasks: 1, money: [{ type: 'income' }, { type: 'expense' }, { type: 'expense' }], dates: [{ kind: 'anniversary' }] }))
  assert.deepEqual(chips.map((c) => c.label), ['1 Task', '2 Expenses', '1 Income', '1 Anniversary'])
  assert.deepEqual(chips.map((c) => c.kind), ['task', 'expense', 'income', 'anniversary'])
})

test('the ownership line covers each ownership that is present', () => {
  assert.equal(ownershipSummary({ personal: 1, organizational: 2 }), '1 personal · 2 organizational')
  assert.equal(ownershipSummary({ personal: 0, organizational: 1 }), '1 organizational')
  assert.equal(ownershipSummary({ personal: 0, organizational: 0 }), '')
})

// ---------- ownership defaults ----------

test('ownership defaults from the account type', () => {
  assert.equal(defaultOwnership('business'), 'organizational')
  assert.equal(defaultOwnership('individual'), 'personal')
  assert.equal(defaultOwnership(undefined), 'personal')
})

test('an entry without ownership (an old server) reads as the account-type default', () => {
  assert.equal(ownershipOf({}, 'business'), 'organizational')
  assert.equal(ownershipOf({}, 'individual'), 'personal')
  assert.equal(ownershipOf({ ownership: 'personal' }, 'business'), 'personal')
  assert.equal(ownershipOf({ ownership: 'organizational' }, 'individual'), 'organizational')
  assert.equal(ownershipOf({ ownership: 'weird' }, 'individual'), 'personal')
})

test('a candidate carries its own ownership and type, else the client decides', () => {
  assert.equal(readOwnership('organizational', 'individual'), 'organizational')
  assert.equal(readOwnership({ value: 'personal', confidence: 0.9 }, 'business'), 'personal')
  assert.equal(readOwnership(undefined, 'business'), 'organizational')
  assert.equal(readOwnership('nonsense', 'individual'), 'personal')
  assert.equal(readType('income'), 'income')
  assert.equal(readType({ value: 'income', confidence: 1 }), 'income')
  assert.equal(readType(undefined), 'expense')
  assert.equal(readType('whatever'), 'expense')
})

test('the My views filter reads the URL, anything unknown is All', () => {
  assert.equal(parseOwnershipFilter('personal'), 'personal')
  assert.equal(parseOwnershipFilter('organizational'), 'organizational')
  assert.equal(parseOwnershipFilter('x'), 'all')
  assert.equal(parseOwnershipFilter(null), 'all')
  assert.deepEqual([...OWNERSHIPS], ['personal', 'organizational'])
})

const entry = (id: string, ownership?: 'personal' | 'organizational'): Expense => ({ id, type: 'expense', userId: 'u', amount: 1, currency: 'INR', category: 'other', description: id, spentOn: '2026-12-01', source: 'form', createdAt: '2026-12-01T00:00:00Z', ownership })

test('the team view drops personal entries, keeps organizational and legacy rows', () => {
  const rows = [entry('a', 'personal'), entry('b', 'organizational'), entry('c')]
  assert.deepEqual(organizationalOnly(rows).map((e) => e.id), ['b', 'c'])
})

test('the local ownership filter uses the account-type default for legacy rows', () => {
  const rows = [entry('a', 'personal'), entry('b', 'organizational'), entry('c')]
  assert.deepEqual(filterEntriesLocally(rows, { ownership: 'personal' }, 'expense', 'individual').map((e) => e.id).sort(), ['a', 'c'])
  assert.deepEqual(filterEntriesLocally(rows, { ownership: 'organizational' }, 'expense', 'business').map((e) => e.id).sort(), ['b', 'c'])
  assert.equal(filterEntriesLocally(rows, {}, 'expense', 'business').length, 3)
})

// ---------- money drafts ----------

test('amounts parse with commas and reject non-positive input', () => {
  assert.equal(parseAmountInput('1,250.50'), 1250.5)
  assert.ok(isNaN(parseAmountInput('0')))
  assert.ok(isNaN(parseAmountInput('')))
  assert.ok(isNaN(parseAmountInput('abc')))
})

test('a money draft needs an amount, a description and a past or present date', () => {
  const ok = { amount: '450', description: 'Cab', spentOn: '2026-12-03' }
  assert.deepEqual(moneyDraftIssues(ok, '2026-12-04'), {})
  assert.deepEqual(Object.keys(moneyDraftIssues({ amount: '', description: ' ', spentOn: '' }, '2026-12-04')).sort(), ['amount', 'description', 'spentOn'])
  assert.equal(moneyDraftIssues({ ...ok, spentOn: '2026-12-05' }, '2026-12-04').spentOn, 'The date can’t be in the future')
  assert.deepEqual(moneyDraftIssues({ ...ok, spentOn: '2026-12-04' }, '2026-12-04'), {})
})

test('categories never cross between expense and income', () => {
  assert.equal(categoryFor('income', 'salary'), 'salary')
  assert.equal(categoryFor('income', 'travel'), 'other')
  assert.equal(categoryFor('expense', 'salary'), 'other')
  assert.equal(categoryFor('expense', { value: 'food', confidence: 1 }), 'food')
  assert.equal(categoryFor('expense', undefined), 'other')
})

test('switching expense <-> income resets a category of the other type only', () => {
  assert.deepEqual(switchMoneyType({ type: 'expense' as const, category: 'travel' }, 'income'), { type: 'income', category: 'other' })
  assert.deepEqual(switchMoneyType({ type: 'income' as const, category: 'other' }, 'expense'), { type: 'expense', category: 'other' })
  // the AI's own suggestion comes back when it fits the type: Expense -> Income -> Expense keeps "travel"
  assert.equal(switchMoneyType({ type: 'income' as const, category: 'other' }, 'expense', { value: 'travel', confidence: 0.8 }).category, 'travel')
  assert.equal(switchMoneyType({ type: 'expense' as const, category: 'travel' }, 'income', { value: 'travel', confidence: 0.8 }).category, 'other')
  assert.equal(switchMoneyType({ type: 'expense' as const, category: 'other' }, 'income', 'salary').category, 'salary')
  const same = { type: 'expense' as const, category: 'food' }
  assert.equal(switchMoneyType(same, 'expense'), same)
})

test('an amount is guessed from free text', () => {
  assert.deepEqual(guessAmount('paid ₹450 for the cab'), { amount: '450', currency: 'INR' })
  assert.deepEqual(guessAmount('received 20k from the client'), { amount: '20000', currency: undefined })
  assert.deepEqual(guessAmount('Rs. 1,250.50 lunch'), { amount: '1250.5', currency: 'INR' })
  assert.deepEqual(guessAmount('2 lakh bonus'), { amount: '200000', currency: undefined })
  assert.equal(guessAmount('send the report'), undefined)
})

// ---------- changing kind ----------

test('a task becomes an expense: the text is the description, a number in it the amount, the date never in the future', () => {
  const m = moneyFromSeed({ sourceText: 'paid 450 for the cab', text: 'Paid for the cab', ymd: '2026-12-20' }, '2026-12-04')
  assert.equal(m.amount, '450')
  assert.equal(m.description, 'Paid for the cab')
  assert.equal(m.spentOn, '2026-12-04') // a future due day is clamped to today
  assert.equal(moneyFromSeed({ sourceText: '', text: 'Cab', ymd: '2026-12-01' }, '2026-12-04').spentOn, '2026-12-01')
  assert.equal(moneyFromSeed({ sourceText: '', text: 'Cab' }, '2026-12-04').amount, '')
})

test('money becomes a task keeping its text; a date becomes a wish task due on the day', () => {
  assert.deepEqual(taskFromSeed({ sourceText: 'paid 450 for the cab', text: 'Cab' }, 'money'), { title: 'Cab', description: 'paid 450 for the cab', dueYmd: undefined })
  const t = taskFromSeed({ sourceText: 'x', text: 'Aditya', name: 'Aditya', ymd: '2026-12-31' }, 'birthday')
  assert.equal(t.title, 'Wish Aditya a happy birthday')
  assert.equal(t.dueYmd, '2026-12-31')
  assert.equal(taskFromSeed({ sourceText: '', text: '', name: 'Meera' }, 'anniversary').title, 'Wish Meera a happy anniversary')
  assert.equal(taskFromSeed({ sourceText: '', text: '' }, 'birthday').title, 'Birthday reminder')
})

test('a task or money becomes a date: the name is guessed, the day comes from the date', () => {
  const d = dateFromSeed({ sourceText: 'remind me on 31 dec to wish Aditya happy birthday', text: 'Wish Aditya happy birthday', ymd: '2026-12-31' })
  assert.deepEqual(d, { name: 'Aditya', month: '12', day: '31', note: '' })
  assert.deepEqual(dateFromSeed({ sourceText: 'cab', text: 'cab' }), { name: '', month: '', day: '', note: '' })
})

test('person names are found around "wish" and possessives, not at the sentence start', () => {
  assert.equal(guessPersonName('Remind me on 31 Dec to wish Aditya happy birthday'), 'Aditya')
  assert.equal(guessPersonName('Priya’s anniversary is on 5 March'), 'Priya')
  assert.equal(guessPersonName('Send the report to Priya by Friday'), 'Priya')
  assert.equal(guessPersonName('Send the report by Friday'), '')
})

test('the next occurrence of a day is this year or next', () => {
  assert.equal(nextOccurrenceYmd(12, 31, '2026-12-04'), '2026-12-31')
  assert.equal(nextOccurrenceYmd(1, 15, '2026-12-04'), '2027-01-15')
  assert.equal(nextOccurrenceYmd(12, 4, '2026-12-04'), '2026-12-04')
  assert.equal(nextOccurrenceYmd(13, 1, '2026-12-04'), undefined)
})

// ---------- one task fills the form ----------

test('one task fills only the fields it has', () => {
  const fill = formFillOf({ actionItem: { value: 'Submit the GST report', confidence: 0.9 }, deadline: { value: '2026-12-11T18:00:00.000Z' }, priority: { value: 'high', confidence: 0.8 }, category: { categoryId: 'cat_fin' }, tags: { value: ['gst'], confidence: 0.7 }, description: 'Submit the GST report' })
  assert.deepEqual(fill, { title: 'Submit the GST report', dueAt: '2026-12-11T18:00:00.000Z', priority: 'high', categoryId: 'cat_fin', tags: ['gst'] })
  assert.deepEqual(filledFieldNames(fill), ['title', 'deadline', 'category', 'priority', 'tags'])
  assert.deepEqual(formFillOf({ actionItem: 'Call Priya' }), { title: 'Call Priya' })
  assert.deepEqual(formFillOf({ actionItem: { value: 'x' }, priority: { value: 'urgent' } }), { title: 'x' })
})

// ---------- after saving ----------

test('each kind has one destination page, money opens the right My view', () => {
  assert.equal(destinationOf('task'), 'tasks')
  assert.equal(destinationOf('expense'), 'expenses')
  assert.equal(destinationOf('income'), 'income')
  assert.equal(destinationOf('birthday'), 'dates')
  assert.equal(destinationOf('anniversary'), 'dates')
  assert.equal(destinationPath('tasks'), '/app/tasks')
  assert.equal(destinationPath('dates'), '/app/celebrations')
  assert.equal(destinationPath('expenses'), '/app/accounts?view=my-expenses')
  assert.equal(destinationPath('income', 'organizational'), '/app/accounts?view=my-income&ownership=organizational')
})

test('we only jump to a page when every saved item went to the same one', () => {
  assert.equal(singleDestination(['dates']), 'dates')
  assert.equal(singleDestination(['tasks', 'tasks']), 'tasks')
  assert.equal(singleDestination(['tasks', 'income']), undefined)
  assert.equal(singleDestination([]), undefined)
  assert.equal(sharedOwnership([{ ownership: 'personal' }, { ownership: 'personal' }]), 'personal')
  assert.equal(sharedOwnership([{ ownership: 'personal' }, { ownership: 'organizational' }]), undefined)
})
